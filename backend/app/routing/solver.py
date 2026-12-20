"""Stateless OSMnx/NetworkX routing solver and dynamic edge invalidation engine."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
import math
import threading
from typing import Any

import networkx as nx

from backend.app.routing.sites import SITE_CONFIGS
from backend.app.schemas.protocol import ContingencyType, GeoJsonLngLat, RouteMode

EARTH_RADIUS_M: float = 6_371_000.0
MIN_HEURISTIC_UPPER_SPEED_KPH: float = 120.0
AERIAL_CRUISE_SPEED_KPH: float = 180.0
DEFAULT_EDGE_SPEED_KPH: float = 30.0
DEFAULT_AERIAL_STEPS: int = 10
DEDUP_DISTANCE_M: float = 30.0
REJECTED_EDGE_PENALTY: float = 8.0
COORDINATE_MATCH_TOL_DEG: float = 1e-8


class UnknownSiteError(KeyError):
    """Raised when a requested site_id is not present in SITE_CONFIGS."""


class RouteNotFoundError(RuntimeError):
    """Raised when ground connectivity is severed and aerial fallback is off."""


@dataclass(frozen=True, slots=True)
class BlockedPoint:
    """Circular hazard zone in GeoJSON [lng, lat] coordinates with radius_m."""

    lng: float
    lat: float
    radius_m: float = 75.0


@dataclass(frozen=True, slots=True)
class InvalidatedEdge:
    """Identifier and metadata for a blocked MultiDiGraph road edge."""

    u: int
    v: int
    key: int
    road_name: str
    distance_m: float


@dataclass(frozen=True, slots=True)
class InvalidationResult:
    """Outcome of querying compromised edges around a blockage location."""

    site_id: str
    radius_m: float
    invalidated_edges: tuple[InvalidatedEdge, ...]
    snapped_blockage_lnglat: GeoJsonLngLat

    @property
    def invalidated_edges_count(self) -> int:
        """Return total number of invalidated directed road edges."""
        return len(self.invalidated_edges)


@dataclass(frozen=True, slots=True)
class ComputedRouteResult:
    """Resolved ground or multimodal aerial corridor in GeoJSON [lng, lat] order."""

    site_id: str
    route_id: str
    route_label: str
    coordinates: list[GeoJsonLngLat]
    distance_km: float
    eta_seconds: float
    mode: RouteMode
    blocked_edges_count: int
    ground_reachable: bool
    contingency_type: ContingencyType = "none"
    edge_keys: tuple[tuple[int, int, int], ...] = ()


@dataclass(frozen=True, slots=True)
class SiteGraphStats:
    """Summary metrics and anchors for a loaded site road network."""

    site_id: str
    name: str
    bbox: tuple[float, float, float, float]
    node_count: int
    edge_count: int
    main_component_nodes: int
    default_origin: GeoJsonLngLat
    default_destination: GeoJsonLngLat
    default_hazard_point: GeoJsonLngLat


@dataclass(frozen=True, slots=True)
class TopologyNodeData:
    """Cleaned node record for geospatial topology serialization."""

    id: str
    lon: float
    lat: float


@dataclass(frozen=True, slots=True)
class TopologyEdgeData:
    """Deduplicated road edge record preserving curved GraphML coordinates."""

    u: str
    v: str
    coords: tuple[GeoJsonLngLat, ...]
    length_m: float
    highway: str


@dataclass(frozen=True, slots=True)
class SiteTopology:
    """Full cleaned road graph topology for interactive 2D/3D site rendering."""

    site_id: str
    bbox: tuple[float, float, float, float]
    center: GeoJsonLngLat
    nodes: tuple[TopologyNodeData, ...]
    edges: tuple[TopologyEdgeData, ...]


@dataclass(slots=True)
class _SiteGraphIndex:
    """Precomputed read-only spatial lookup index for a loaded MultiDiGraph."""

    graph: nx.MultiDiGraph
    main_component_nodes: tuple[int, ...]
    max_speed_kph: float
    edge_geometries: dict[tuple[int, int, int], tuple[GeoJsonLngLat, ...]]


_CACHE_LOCK = threading.RLock()
_INDEX_CACHE: dict[str, _SiteGraphIndex] = {}


def haversine_m(lng1: float, lat1: float, lng2: float, lat2: float) -> float:
    """Compute great-circle distance in meters between two [lng, lat] points."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lng2 - lng1)
    hav = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2.0) ** 2
    )
    return 2.0 * EARTH_RADIUS_M * math.asin(math.sqrt(min(1.0, hav)))


def _coords_close(
    a: GeoJsonLngLat,
    b: GeoJsonLngLat,
    tol_deg: float = COORDINATE_MATCH_TOL_DEG,
) -> bool:
    """Return True when two [lng, lat] points match within coordinate tolerance."""
    return abs(a[0] - b[0]) <= tol_deg and abs(a[1] - b[1]) <= tol_deg


def _parse_wkt_linestring_points(wkt_text: str) -> list[GeoJsonLngLat]:
    """Parse an OSMnx WKT LINESTRING attribute into raw [lng, lat] points."""
    stripped = wkt_text.strip()
    upper = stripped.upper()
    if (
        not upper.startswith("LINESTRING")
        or "EMPTY" in upper
        or "(" not in stripped
        or ")" not in stripped
    ):
        return []
    inner = stripped[stripped.find("(") + 1 : stripped.rfind(")")]
    pts: list[GeoJsonLngLat] = []
    for raw_pair in inner.split(","):
        parts = raw_pair.strip().split()
        if len(parts) < 2:
            continue
        try:
            lng = float(parts[0])
            lat = float(parts[1])
        except ValueError:
            return []
        if not (math.isfinite(lng) and math.isfinite(lat)):
            return []
        pts.append((lng, lat))
    return pts


def _extract_raw_edge_points(raw_geom: Any) -> list[GeoJsonLngLat]:
    """Extract raw [lng, lat] pairs from a WKT string, Shapely geometry, or sequence."""
    if raw_geom is None:
        return []
    if isinstance(raw_geom, str):
        return _parse_wkt_linestring_points(raw_geom)
    if hasattr(raw_geom, "coords"):
        pts: list[GeoJsonLngLat] = []
        for coord in raw_geom.coords:
            if len(coord) >= 2:
                lng = float(coord[0])
                lat = float(coord[1])
                if math.isfinite(lng) and math.isfinite(lat):
                    pts.append((lng, lat))
        return pts
    if isinstance(raw_geom, Sequence) and not isinstance(raw_geom, (bytes, bytearray)):
        pts = []
        for item in raw_geom:
            if isinstance(item, Sequence) and len(item) >= 2:
                try:
                    lng = float(item[0])
                    lat = float(item[1])
                except (TypeError, ValueError):
                    return []
                if math.isfinite(lng) and math.isfinite(lat):
                    pts.append((lng, lat))
        return pts
    return []


def _orient_edge_coordinates(
    pts: Sequence[GeoJsonLngLat],
    u_coord: GeoJsonLngLat,
    v_coord: GeoJsonLngLat,
) -> tuple[GeoJsonLngLat, ...]:
    """Orient edge polyline u -> v, anchor terminal endpoints, and deduplicate."""
    if len(pts) < 2:
        return (u_coord, v_coord)

    ordered = list(pts)
    forward_error = haversine_m(
        u_coord[0], u_coord[1], ordered[0][0], ordered[0][1]
    ) + haversine_m(v_coord[0], v_coord[1], ordered[-1][0], ordered[-1][1])
    reverse_error = haversine_m(
        u_coord[0], u_coord[1], ordered[-1][0], ordered[-1][1]
    ) + haversine_m(v_coord[0], v_coord[1], ordered[0][0], ordered[0][1])
    if reverse_error < forward_error:
        ordered.reverse()

    if not _coords_close(ordered[0], u_coord):
        ordered.insert(0, u_coord)
    if not _coords_close(ordered[-1], v_coord):
        ordered.append(v_coord)

    deduped: list[GeoJsonLngLat] = []
    for pt in ordered:
        if not deduped or not _coords_close(pt, deduped[-1]):
            deduped.append(pt)

    if len(deduped) < 2:
        return (u_coord, v_coord)
    return tuple(deduped)


def extract_edge_coordinates(
    graph: nx.MultiDiGraph,
    u: int,
    v: int,
    key: int = 0,
) -> tuple[GeoJsonLngLat, ...]:
    """Extract road-snapped [lng, lat] coordinates for edge (u, v, key) oriented u -> v."""
    u_node = graph.nodes[u]
    v_node = graph.nodes[v]
    u_coord: GeoJsonLngLat = (float(u_node["x"]), float(u_node["y"]))
    v_coord: GeoJsonLngLat = (float(v_node["x"]), float(v_node["y"]))
    edge_data = graph[u][v][key]
    raw_pts = _extract_raw_edge_points(edge_data.get("geometry"))
    if len(raw_pts) < 2:
        return (u_coord, v_coord)
    return _orient_edge_coordinates(raw_pts, u_coord, v_coord)


def _point_to_segment_distance_m(
    p_lng: float,
    p_lat: float,
    a_lng: float,
    a_lat: float,
    b_lng: float,
    b_lat: float,
) -> tuple[float, GeoJsonLngLat]:
    """Return Haversine distance (meters) and closest [lng, lat] on segment AB."""
    cos_lat = max(math.cos(math.radians(p_lat)), 1e-6)
    deg_to_m_lat = math.pi * EARTH_RADIUS_M / 180.0
    deg_to_m_lng = deg_to_m_lat * cos_lat

    ax = (a_lng - p_lng) * deg_to_m_lng
    ay = (a_lat - p_lat) * deg_to_m_lat
    bx = (b_lng - p_lng) * deg_to_m_lng
    by = (b_lat - p_lat) * deg_to_m_lat

    dx = bx - ax
    dy = by - ay
    seg_len_sq = dx * dx + dy * dy
    if seg_len_sq <= 1e-12:
        return haversine_m(p_lng, p_lat, a_lng, a_lat), (a_lng, a_lat)

    t = max(0.0, min(1.0, -(ax * dx + ay * dy) / seg_len_sq))
    closest_lng = a_lng + t * (b_lng - a_lng)
    closest_lat = a_lat + t * (b_lat - a_lat)
    dist_m = haversine_m(p_lng, p_lat, closest_lng, closest_lat)
    return dist_m, (closest_lng, closest_lat)


def _point_to_polyline_distance_m(
    p_lng: float,
    p_lat: float,
    polyline: tuple[GeoJsonLngLat, ...],
) -> tuple[float, GeoJsonLngLat]:
    """Return minimum Haversine distance (m) and closest point on a polyline."""
    best_dist = float("inf")
    best_pt: GeoJsonLngLat = polyline[0]
    for idx in range(len(polyline) - 1):
        a_lng, a_lat = polyline[idx]
        b_lng, b_lat = polyline[idx + 1]
        dist_m, closest_pt = _point_to_segment_distance_m(
            p_lng, p_lat, a_lng, a_lat, b_lng, b_lat
        )
        if dist_m < best_dist:
            best_dist = dist_m
            best_pt = closest_pt
    return best_dist, best_pt


def _build_site_index(site_id: str) -> _SiteGraphIndex:
    """Load GraphML from disk, normalize types, and precompute SCC + geometries."""
    if site_id not in SITE_CONFIGS:
        raise UnknownSiteError(f"Unknown site_id '{site_id}'.")

    site_cfg = SITE_CONFIGS[site_id]
    if not site_cfg.graph_path.exists():
        raise FileNotFoundError(
            f"Offline GraphML missing for '{site_id}' at {site_cfg.graph_path}."
        )

    graph = nx.read_graphml(
        site_cfg.graph_path,
        node_type=int,
        edge_key_type=int,
        force_multigraph=True,
    )

    for _, node_data in graph.nodes(data=True):
        node_data["x"] = float(node_data["x"])
        node_data["y"] = float(node_data["y"])

    max_speed = MIN_HEURISTIC_UPPER_SPEED_KPH
    edge_geometries: dict[tuple[int, int, int], tuple[GeoJsonLngLat, ...]] = {}

    for u, v, key, edge_data in graph.edges(keys=True, data=True):
        u_coord: GeoJsonLngLat = (graph.nodes[u]["x"], graph.nodes[u]["y"])
        v_coord: GeoJsonLngLat = (graph.nodes[v]["x"], graph.nodes[v]["y"])

        raw_len = edge_data.get("length")
        length_m = (
            float(raw_len)
            if raw_len is not None
            else max(haversine_m(*u_coord, *v_coord), 1.0)
        )
        raw_speed = edge_data.get("speed_kph")
        speed_kph = (
            float(raw_speed)
            if raw_speed is not None
            else DEFAULT_EDGE_SPEED_KPH
        )
        raw_tt = edge_data.get("travel_time")
        if site_cfg.speed_bounds_kph is not None:
            min_bound_kph, max_bound_kph = site_cfg.speed_bounds_kph
            speed_kph = max(min_bound_kph, min(max_bound_kph, speed_kph))
            travel_time = max(length_m / (max(speed_kph, 5.0) / 3.6), 0.01)
        else:
            travel_time = (
                float(raw_tt)
                if raw_tt is not None
                else max(length_m / (max(speed_kph, 5.0) / 3.6), 0.01)
            )

        edge_data["length"] = length_m
        edge_data["speed_kph"] = speed_kph
        edge_data["travel_time"] = travel_time
        if speed_kph > max_speed:
            max_speed = speed_kph

        edge_geometries[(u, v, key)] = extract_edge_coordinates(graph, u, v, key)

    sccs = list(nx.strongly_connected_components(graph))
    if sccs:
        main_scc = max(sccs, key=len)
        main_nodes = tuple(sorted(main_scc))
    else:
        wccs = list(nx.weakly_connected_components(graph))
        main_nodes = tuple(sorted(max(wccs, key=len))) if wccs else ()

    return _SiteGraphIndex(
        graph=graph,
        main_component_nodes=main_nodes,
        max_speed_kph=max_speed,
        edge_geometries=edge_geometries,
    )


def _get_site_index(site_id: str) -> _SiteGraphIndex:
    """Return cached _SiteGraphIndex for site_id, loading lazily if absent."""
    with _CACHE_LOCK:
        if site_id not in _INDEX_CACHE:
            _INDEX_CACHE[site_id] = _build_site_index(site_id)
        return _INDEX_CACHE[site_id]


def load_site_graph(site_id: str) -> nx.MultiDiGraph:
    """Return the cached base MultiDiGraph for the requested site_id."""
    return _get_site_index(site_id).graph


def get_site_stats(site_id: str) -> SiteGraphStats:
    """Return node/edge counts and configured anchors for one site."""
    index = _get_site_index(site_id)
    cfg = SITE_CONFIGS[site_id]
    return SiteGraphStats(
        site_id=cfg.site_id,
        name=cfg.name,
        bbox=cfg.bbox,
        node_count=index.graph.number_of_nodes(),
        edge_count=index.graph.number_of_edges(),
        main_component_nodes=len(index.main_component_nodes),
        default_origin=cfg.default_origin,
        default_destination=cfg.default_destination,
        default_hazard_point=cfg.default_hazard_point,
    )


def _normalize_highway_tag(raw_highway: Any) -> str:
    """Coerce GraphML scalar or stringified list highway attributes into one label."""
    if isinstance(raw_highway, (list, tuple)):
        candidates = [str(item).strip() for item in raw_highway if str(item).strip()]
        return candidates[0] if candidates else "unclassified"
    text = str(raw_highway or "").strip()
    if not text:
        return "unclassified"
    if text.startswith("[") and text.endswith("]"):
        inner = text[1:-1].split(",")[0].strip().strip("'\"")
        return inner or "unclassified"
    return text


def get_site_topology(site_id: str) -> SiteTopology:
    """Return deduplicated undirected road nodes and curved edges for a site."""
    index = _get_site_index(site_id)
    cfg = SITE_CONFIGS[site_id]
    west, south, east, north = cfg.bbox
    center: GeoJsonLngLat = ((west + east) / 2.0, (south + north) / 2.0)

    nodes = tuple(
        TopologyNodeData(
            id=str(node_id),
            lon=round(float(node_data["x"]), 7),
            lat=round(float(node_data["y"]), 7),
        )
        for node_id, node_data in sorted(
            index.graph.nodes(data=True),
            key=lambda item: str(item[0]),
        )
    )

    seen_pairs: set[tuple[int, int, int]] = set()
    edges: list[TopologyEdgeData] = []
    for u, v, key, data in index.graph.edges(keys=True, data=True):
        pair_key = (min(u, v), max(u, v), key)
        if pair_key in seen_pairs:
            continue
        seen_pairs.add(pair_key)

        raw_coords = index.edge_geometries.get((u, v, key))
        if not raw_coords or len(raw_coords) < 2:
            raw_coords = (
                (float(index.graph.nodes[u]["x"]), float(index.graph.nodes[u]["y"])),
                (float(index.graph.nodes[v]["x"]), float(index.graph.nodes[v]["y"])),
            )
        cleaned_coords = tuple(
            (round(float(lng), 7), round(float(lat), 7))
            for lng, lat in raw_coords
        )
        raw_len = data.get("length")
        length_m = max(float(raw_len) if raw_len is not None else 1.0, 0.5)
        edges.append(
            TopologyEdgeData(
                u=str(u),
                v=str(v),
                coords=cleaned_coords,
                length_m=round(length_m, 2),
                highway=_normalize_highway_tag(data.get("highway")),
            )
        )

    return SiteTopology(
        site_id=cfg.site_id,
        bbox=cfg.bbox,
        center=center,
        nodes=nodes,
        edges=tuple(edges),
    )


def clear_graph_cache() -> None:
    """Clear the in-memory graph cache cleanly (intended for test isolation)."""
    with _CACHE_LOCK:
        _INDEX_CACHE.clear()


def _snap_to_main_component(
    index: _SiteGraphIndex,
    lng: float,
    lat: float,
) -> int:
    """Snap [lng, lat] to the nearest node in the site's main SCC component."""
    if not index.main_component_nodes:
        raise RouteNotFoundError("Road graph contains zero connected nodes.")
    nodes = index.graph.nodes
    return min(
        index.main_component_nodes,
        key=lambda node_id: haversine_m(
            lng, lat, nodes[node_id]["x"], nodes[node_id]["y"]
        ),
    )


def _find_edges_within_radius(
    index: _SiteGraphIndex,
    lng: float,
    lat: float,
    radius_m: float,
) -> tuple[list[InvalidatedEdge], GeoJsonLngLat]:
    """Identify all edges within radius_m of [lng, lat] and snap point."""
    graph = index.graph
    matched: list[InvalidatedEdge] = []
    closest_dist = float("inf")
    snapped_pt: GeoJsonLngLat = (lng, lat)

    for u, v, key, data in graph.edges(keys=True, data=True):
        u_lng = graph.nodes[u]["x"]
        u_lat = graph.nodes[u]["y"]
        edge_len = float(data["length"])

        # Triangle-inequality fast reject before exact polyline projection.
        if haversine_m(lng, lat, u_lng, u_lat) > (radius_m + edge_len + 25.0):
            continue

        polyline = index.edge_geometries[(u, v, key)]
        dist_m, candidate_pt = _point_to_polyline_distance_m(lng, lat, polyline)
        if dist_m <= radius_m:
            raw_name = data.get("name")
            road_name = str(raw_name) if raw_name else "Unnamed Access Way"
            matched.append(
                InvalidatedEdge(
                    u=u,
                    v=v,
                    key=key,
                    road_name=road_name,
                    distance_m=round(dist_m, 2),
                )
            )
            if dist_m < closest_dist:
                closest_dist = dist_m
                snapped_pt = candidate_pt

    return matched, snapped_pt


def invalidate_edges_near(
    site_id: str,
    lng: float,
    lat: float,
    radius_m: float = 75.0,
) -> InvalidationResult:
    """Find all edges passing within radius_m of a GeoJSON [lng, lat] hazard."""
    if radius_m < 0.0:
        raise ValueError("radius_m must be non-negative.")

    index = _get_site_index(site_id)
    matched, snapped_pt = _find_edges_within_radius(index, lng, lat, radius_m)
    return InvalidationResult(
        site_id=site_id,
        radius_m=radius_m,
        invalidated_edges=tuple(matched),
        snapped_blockage_lnglat=snapped_pt,
    )


def snap_coordinate_to_road_network(
    site_id: str,
    lng: float,
    lat: float,
) -> GeoJsonLngLat:
    """Snap a GeoJSON [lng, lat] point to the nearest road segment or connected node."""
    index = _get_site_index(site_id)
    matched, snapped_pt = _find_edges_within_radius(index, lng, lat, radius_m=500.0)
    if matched:
        return (round(float(snapped_pt[0]), 6), round(float(snapped_pt[1]), 6))
    nearest_node = _snap_to_main_component(index, lng, lat)
    node_data = index.graph.nodes[nearest_node]
    return (round(float(node_data["x"]), 6), round(float(node_data["y"]), 6))


def point_to_route_distance_m(
    lng: float,
    lat: float,
    route_coords: Sequence[GeoJsonLngLat],
) -> float:
    """Return minimum Haversine distance in meters from [lng, lat] to a route polyline."""
    if not route_coords:
        return float("inf")
    if len(route_coords) == 1:
        return round(haversine_m(lng, lat, route_coords[0][0], route_coords[0][1]), 2)
    dist_m, _closest = _point_to_polyline_distance_m(lng, lat, tuple(route_coords))
    return round(float(dist_m), 2)


def _build_aerial_corridor(
    site_id: str,
    origin_lnglat: GeoJsonLngLat,
    dest_lnglat: GeoJsonLngLat,
    blocked_edges_count: int,
) -> ComputedRouteResult:
    """Synthesize a direct 180 km/h aerial fallback corridor between endpoints."""
    origin_lng, origin_lat = origin_lnglat
    dest_lng, dest_lat = dest_lnglat

    waypoints: list[GeoJsonLngLat] = []
    for step_idx in range(DEFAULT_AERIAL_STEPS + 1):
        frac = step_idx / DEFAULT_AERIAL_STEPS
        lng = origin_lng + (dest_lng - origin_lng) * frac
        lat = origin_lat + (dest_lat - origin_lat) * frac
        waypoints.append((round(lng, 6), round(lat, 6)))

    # Preserve exact caller endpoints at ends.
    waypoints[0] = origin_lnglat
    waypoints[-1] = dest_lnglat

    dist_m = haversine_m(origin_lng, origin_lat, dest_lng, dest_lat)
    cruise_mps = AERIAL_CRUISE_SPEED_KPH / 3.6
    eta_seconds = round(dist_m / cruise_mps, 2)

    return ComputedRouteResult(
        site_id=site_id,
        route_id=f"aerial-{site_id}",
        route_label="SKY CORRIDOR (AERIAL MULTIMODAL VECTOR)",
        coordinates=waypoints,
        distance_km=round(dist_m / 1000.0, 3),
        eta_seconds=eta_seconds,
        mode="aerial",
        blocked_edges_count=blocked_edges_count,
        ground_reachable=False,
        contingency_type="aerial_fallback",
    )


def _match_edge_avoid_keywords(
    edge_data: dict[str, object],
    keywords: tuple[str, ...],
) -> bool:
    """Return True when an edge name matches any lowercased avoidance keyword."""
    if not keywords:
        return False
    raw_name = edge_data.get("name")
    if isinstance(raw_name, (list, tuple)):
        normalized = " ".join(str(item) for item in raw_name).lower()
    elif isinstance(raw_name, str):
        normalized = raw_name.lower()
    else:
        return False
    return any(kw in normalized for kw in keywords)


def deduplicate_blocked_points(
    points: Sequence[BlockedPoint],
    merge_distance_m: float = DEDUP_DISTANCE_M,
) -> list[BlockedPoint]:
    """Merge hazard points within merge_distance_m keeping the larger radius."""
    merged: list[BlockedPoint] = []
    for pt in points:
        if pt.radius_m < 0.0:
            raise ValueError("BlockedPoint radius_m must be non-negative.")
        matched_idx: int | None = None
        for idx, existing in enumerate(merged):
            if haversine_m(existing.lng, existing.lat, pt.lng, pt.lat) <= merge_distance_m:
                matched_idx = idx
                break
        if matched_idx is not None:
            existing = merged[matched_idx]
            if pt.radius_m > existing.radius_m:
                merged[matched_idx] = BlockedPoint(
                    lng=existing.lng,
                    lat=existing.lat,
                    radius_m=pt.radius_m,
                )
        else:
            merged.append(pt)
    return merged


def select_middle_edges(
    edges: Sequence[tuple[int, int, int]],
    middle_fraction: float = 0.60,
) -> tuple[tuple[int, int, int], ...]:
    """Extract the middle 60% segment of edges so A* can pivot corridors."""
    n = len(edges)
    if n == 0:
        return ()
    if n <= 2:
        return tuple(edges)
    margin = int((n * (1.0 - middle_fraction)) / 2.0)
    if margin == 0:
        margin = 1
    if (n - 2 * margin) < 1:
        mid = n // 2
        return (edges[mid],)
    return tuple(edges[margin : n - margin])


def _expand_penalized_edges(
    penalized_edges: (
        Sequence[tuple[int, int, int]]
        | Sequence[Sequence[tuple[int, int, int]]]
        | None
    ),
) -> set[tuple[int, int, int]]:
    """Expand one or more rejected routes' edge lists to middle-60% penalty set."""
    if not penalized_edges:
        return set()
    first = penalized_edges[0]
    penalized: set[tuple[int, int, int]] = set()
    # Flat sequence of (u, v, key) tuples where first[0] is int
    if isinstance(first, (tuple, list)) and first and isinstance(first[0], int):
        flat = [
            (int(item[0]), int(item[1]), int(item[2]))
            for item in penalized_edges  # type: ignore[union-attr]
        ]
        penalized.update(select_middle_edges(flat))
        return penalized

    # Sequence of rejected route edge sequences
    for route_seq in penalized_edges:
        if not route_seq:
            continue
        edges = [
            (int(item[0]), int(item[1]), int(item[2]))
            for item in route_seq  # type: ignore[union-attr]
        ]
        penalized.update(select_middle_edges(edges))
    return penalized


def _reconstruct_route_from_nodes(
    index: _SiteGraphIndex,
    node_path: list[int],
    blocked_keys: set[tuple[int, int, int]],
    *,
    site_id: str,
    route_id: str,
    route_label: str,
    ground_reachable: bool,
    contingency_type: ContingencyType,
    penalized_keys: set[tuple[int, int, int]] | None = None,
) -> ComputedRouteResult:
    """Build road polyline geometries, length, and ETA from ordered graph nodes."""
    base_graph = index.graph
    if not node_path:
        raise RouteNotFoundError(f"Empty path computed for '{site_id}'.")

    penalized = penalized_keys or set()
    total_length_m = 0.0
    total_eta_s = 0.0
    first_node = base_graph.nodes[node_path[0]]
    coords: list[GeoJsonLngLat] = []
    chosen_edges: list[tuple[int, int, int]] = []

    if len(node_path) == 1:
        coords.append((float(first_node["x"]), float(first_node["y"])))

    for idx in range(len(node_path) - 1):
        u = node_path[idx]
        v = node_path[idx + 1]
        active_edges = [
            (k, d)
            for k, d in base_graph[u][v].items()
            if (u, v, k) not in blocked_keys
        ]
        best_key, best_data = min(
            active_edges,
            key=lambda item: float(item[1]["travel_time"])
            * (REJECTED_EDGE_PENALTY if (u, v, item[0]) in penalized else 1.0),
        )
        chosen_edges.append((u, v, best_key))
        total_length_m += float(best_data["length"])
        total_eta_s += float(best_data["travel_time"])

        edge_pts = index.edge_geometries.get((u, v, best_key))
        if not edge_pts:
            edge_pts = extract_edge_coordinates(base_graph, u, v, best_key)
        for pt in edge_pts:
            if not coords or not _coords_close(pt, coords[-1]):
                coords.append(pt)

    return ComputedRouteResult(
        site_id=site_id,
        route_id=route_id,
        route_label=route_label,
        coordinates=coords,
        distance_km=round(total_length_m / 1000.0, 3),
        eta_seconds=round(total_eta_s, 2),
        mode="ground",
        blocked_edges_count=len(blocked_keys),
        ground_reachable=ground_reachable,
        contingency_type=contingency_type,
        edge_keys=tuple(chosen_edges),
    )


def _build_safe_approach_prefix_route(
    index: _SiteGraphIndex,
    base_graph: nx.MultiDiGraph,
    orig_node: int,
    dest_node: int,
    blocked_points: list[BlockedPoint],
    avoid_keywords: tuple[str, ...],
    blocked_keys: set[tuple[int, int, int]],
    site_id: str,
) -> ComputedRouteResult | None:
    """Walk the safest pre-hazard road approach stopping outside all blockages."""
    if avoid_keywords:
        def _allow_kw(u: int, v: int, k: int) -> bool:
            return not _match_edge_avoid_keywords(
                base_graph[u][v][k], avoid_keywords
            )

        approach_view = nx.subgraph_view(base_graph, filter_edge=_allow_kw)
    else:
        approach_view = base_graph

    upper_speed_mps = index.max_speed_kph / 3.6
    try:
        full_nodes = list(
            nx.astar_path(
                approach_view,
                orig_node,
                dest_node,
                heuristic=lambda a, b: haversine_m(
                    base_graph.nodes[a]["x"],
                    base_graph.nodes[a]["y"],
                    base_graph.nodes[b]["x"],
                    base_graph.nodes[b]["y"],
                )
                / upper_speed_mps,
                weight="travel_time",
            )
        )
    except nx.NetworkXNoPath:
        return None

    full_result = _reconstruct_route_from_nodes(
        index,
        full_nodes,
        set(),
        site_id=site_id,
        route_id=f"ground-staging-{site_id}",
        route_label="",
        ground_reachable=False,
        contingency_type="staging_extraction",
    )

    safe_coords: list[GeoJsonLngLat] = []
    for pt in full_result.coordinates:
        in_hazard = any(
            haversine_m(pt[0], pt[1], blk.lng, blk.lat) <= blk.radius_m
            for blk in blocked_points
        )
        if in_hazard and safe_coords:
            break
        if not in_hazard:
            safe_coords.append(pt)

    if len(safe_coords) < 2:
        return None

    prefix_m = sum(
        haversine_m(
            safe_coords[i][0],
            safe_coords[i][1],
            safe_coords[i + 1][0],
            safe_coords[i + 1][1],
        )
        for i in range(len(safe_coords) - 1)
    )
    prefix_eta = round(prefix_m / (DEFAULT_EDGE_SPEED_KPH / 3.6), 2)
    return ComputedRouteResult(
        site_id=site_id,
        route_id=f"ground-staging-{site_id}",
        route_label=(
            f"{site_id.upper()} FORWARD STAGING CORRIDOR "
            "(NON-AERIAL EXTRACTION)"
        ),
        coordinates=safe_coords,
        distance_km=round(prefix_m / 1000.0, 3),
        eta_seconds=prefix_eta,
        mode="ground",
        blocked_edges_count=len(blocked_keys),
        ground_reachable=False,
        contingency_type="staging_extraction",
    )


def _build_staging_contingency_route(
    index: _SiteGraphIndex,
    routable_view: nx.MultiDiGraph,
    orig_node: int,
    dest_node: int,
    blocked_points: list[BlockedPoint],
    avoid_keywords: tuple[str, ...],
    blocked_keys: set[tuple[int, int, int]],
    site_id: str,
) -> ComputedRouteResult:
    """Compute a partial ground route to the nearest reachable staging node."""
    base_graph = index.graph
    _, paths = nx.single_source_dijkstra(
        routable_view, orig_node, weight="travel_time"
    )
    candidates = [node_id for node_id in paths if node_id != orig_node]
    dest_x = base_graph.nodes[dest_node]["x"]
    dest_y = base_graph.nodes[dest_node]["y"]

    candidate_routes: list[ComputedRouteResult] = []
    if candidates:
        staging_node = min(
            candidates,
            key=lambda node_id: haversine_m(
                base_graph.nodes[node_id]["x"],
                base_graph.nodes[node_id]["y"],
                dest_x,
                dest_y,
            ),
        )
        candidate_routes.append(
            _reconstruct_route_from_nodes(
                index,
                list(paths[staging_node]),
                blocked_keys,
                site_id=site_id,
                route_id=f"ground-staging-{site_id}",
                route_label=(
                    f"{site_id.upper()} FORWARD STAGING CORRIDOR "
                    "(NON-AERIAL EXTRACTION)"
                ),
                ground_reachable=False,
                contingency_type="staging_extraction",
            )
        )

    prefix_route = _build_safe_approach_prefix_route(
        index,
        base_graph,
        orig_node,
        dest_node,
        blocked_points,
        avoid_keywords,
        blocked_keys,
        site_id,
    )
    if prefix_route is not None:
        candidate_routes.append(prefix_route)

    if candidate_routes:
        return min(
            candidate_routes,
            key=lambda route: haversine_m(
                route.coordinates[-1][0],
                route.coordinates[-1][1],
                dest_x,
                dest_y,
            ),
        )

    origin_pt: GeoJsonLngLat = (
        base_graph.nodes[orig_node]["x"],
        base_graph.nodes[orig_node]["y"],
    )
    return ComputedRouteResult(
        site_id=site_id,
        route_id=f"ground-staging-{site_id}",
        route_label=(
            f"{site_id.upper()} DEPOT STAGING PERIMETER "
            "(NON-AERIAL EXTRACTION)"
        ),
        coordinates=[origin_pt, origin_pt],
        distance_km=0.0,
        eta_seconds=0.0,
        mode="ground",
        blocked_edges_count=len(blocked_keys),
        ground_reachable=False,
        contingency_type="staging_extraction",
    )


def compute_route(
    site_id: str,
    origin_lnglat: GeoJsonLngLat,
    dest_lnglat: GeoJsonLngLat,
    blocked_points: list[BlockedPoint] | None = None,
    allow_aerial_fallback: bool = True,
    avoid_keywords: list[str] | None = None,
    allow_staging_contingency: bool = False,
    penalized_edges: (
        Sequence[tuple[int, int, int]]
        | Sequence[Sequence[tuple[int, int, int]]]
        | None
    ) = None,
) -> ComputedRouteResult:
    """Solve stateless weighted A* path from origin to destination [lng, lat].

    Uses an admissible Haversine straight-line travel-time heuristic matching
    edge ``travel_time`` weights in seconds without mutating the cached base graph.
    Applies an 8x travel-time penalty to middle-60% edges of previously rejected
    routes so successive replans pivot onto physically distinct road corridors.
    """
    index = _get_site_index(site_id)
    base_graph = index.graph

    deduped_blocks = deduplicate_blocked_points(
        blocked_points or [], merge_distance_m=DEDUP_DISTANCE_M
    )
    blocked_keys: set[tuple[int, int, int]] = set()
    for pt in deduped_blocks:
        matched, _ = _find_edges_within_radius(
            index, pt.lng, pt.lat, pt.radius_m
        )
        for edge in matched:
            blocked_keys.add((edge.u, edge.v, edge.key))

    normalized_keywords = tuple(
        kw.strip().lower()
        for kw in (avoid_keywords or [])
        if isinstance(kw, str) and len(kw.strip()) >= 2
    )
    if normalized_keywords:
        for u, v, key, data in base_graph.edges(keys=True, data=True):
            if _match_edge_avoid_keywords(data, normalized_keywords):
                blocked_keys.add((u, v, key))

    penalized_set = _expand_penalized_edges(penalized_edges)

    orig_node = _snap_to_main_component(
        index, origin_lnglat[0], origin_lnglat[1]
    )
    dest_node = _snap_to_main_component(
        index, dest_lnglat[0], dest_lnglat[1]
    )

    def _allow_edge(u: int, v: int, key: int) -> bool:
        return (u, v, key) not in blocked_keys

    routable_view = (
        nx.subgraph_view(base_graph, filter_edge=_allow_edge)
        if blocked_keys
        else base_graph
    )

    upper_speed_mps = index.max_speed_kph / 3.6

    def _travel_time_heuristic(node_a: int, node_b: int) -> float:
        na = base_graph.nodes[node_a]
        nb = base_graph.nodes[node_b]
        return (
            haversine_m(na["x"], na["y"], nb["x"], nb["y"]) / upper_speed_mps
        )

    def _penalized_weight(
        u: int, v: int, edge_dict: dict[int, dict[str, Any]]
    ) -> float:
        return min(
            float(attr.get("travel_time", 1.0))
            * (REJECTED_EDGE_PENALTY if (u, v, k) in penalized_set else 1.0)
            for k, attr in edge_dict.items()
        )

    weight_arg: Any = _penalized_weight if penalized_set else "travel_time"

    try:
        node_path = nx.astar_path(
            routable_view,
            orig_node,
            dest_node,
            heuristic=_travel_time_heuristic,
            weight=weight_arg,
        )
    except nx.NetworkXNoPath as exc:
        if allow_aerial_fallback:
            return _build_aerial_corridor(
                site_id=site_id,
                origin_lnglat=origin_lnglat,
                dest_lnglat=dest_lnglat,
                blocked_edges_count=len(blocked_keys),
            )
        if allow_staging_contingency:
            return _build_staging_contingency_route(
                index,
                routable_view,
                orig_node,
                dest_node,
                deduped_blocks,
                normalized_keywords,
                blocked_keys,
                site_id,
            )
        raise RouteNotFoundError(
            f"No passable ground route on '{site_id}' after excluding "
            f"{len(blocked_keys)} blocked edges."
        ) from exc

    mode_tag = (
        "ground-bypass"
        if (blocked_keys or penalized_set)
        else "ground-primary"
    )
    if blocked_keys:
        seg_noun = "segment" if len(blocked_keys) == 1 else "segments"
        label = (
            f"Alternate rescue route (avoiding {len(blocked_keys)} blocked road {seg_noun})"
        )
    elif penalized_set:
        label = "Alternate rescue route (avoiding previous corridor)"
    else:
        label = "Main rescue route"

    return _reconstruct_route_from_nodes(
        index,
        list(node_path),
        blocked_keys,
        site_id=site_id,
        route_id=f"{mode_tag}-{site_id}",
        route_label=label,
        ground_reachable=True,
        contingency_type="none",
        penalized_keys=penalized_set,
    )
