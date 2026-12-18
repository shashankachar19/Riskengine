"""Offline unit and FastAPI integration tests for Module 1 geospatial routing."""

from __future__ import annotations

import math

import pytest

from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.routing.sites import SITE_CONFIGS
from backend.app.routing.solver import (
    BlockedPoint,
    RouteNotFoundError,
    UnknownSiteError,
    clear_graph_cache,
    compute_route,
    invalidate_edges_near,
    load_site_graph,
)


def _haversine_m(lng1: float, lat1: float, lng2: float, lat2: float) -> float:
    """Return great-circle Haversine distance in meters between [lng, lat] pts."""
    radius_m = 6371000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lng2 - lng1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2.0) ** 2
    )
    return 2.0 * radius_m * math.asin(math.sqrt(min(1.0, a)))


def test_load_site_graph_caches_without_mutation_and_rejects_unknown_site() -> None:
    """Verify in-memory graph caching and UnknownSiteError on missing sites."""
    clear_graph_cache()
    g1 = load_site_graph("mine-crisis")
    g2 = load_site_graph("mine-crisis")
    assert g1 is g2
    assert g1.number_of_nodes() > 0
    assert g1.number_of_edges() > 0

    with pytest.raises(UnknownSiteError):
        load_site_graph("nonexistent-site")


@pytest.mark.parametrize(
    "site_id",
    ["mine-crisis", "flood-response", "dubai-metro-blue"],
)
def test_compute_ground_route_succeeds_offline_for_all_three_sites(
    site_id: str,
) -> None:
    """Verify valid multi-waypoint [lng, lat] ground routes across all 3 canonical sites."""
    site = SITE_CONFIGS[site_id]
    west, south, east, north = site.bbox

    result = compute_route(
        site_id=site_id,
        origin_lnglat=site.default_origin,
        dest_lnglat=site.default_destination,
        blocked_points=[],
        allow_aerial_fallback=False,
    )

    assert result.mode == "ground"
    assert result.ground_reachable is True
    assert result.blocked_edges_count == 0
    assert result.distance_km > 0.1
    assert result.eta_seconds > 5.0
    assert len(result.coordinates) >= 3

    for lng, lat in result.coordinates:
        assert (west - 0.02) <= lng <= (east + 0.02)
        assert (south - 0.02) <= lat <= (north + 0.02)


@pytest.mark.parametrize(
    "site_id",
    ["dubai-metro-blue", "mine-crisis"],
)
def test_midpoint_blockage_produces_distinct_alternate_ground_route(
    site_id: str,
) -> None:
    """Blocking a primary corridor midpoint forces an alternate ground bypass."""
    site = SITE_CONFIGS[site_id]
    base_graph = load_site_graph(site_id)
    initial_edge_count = base_graph.number_of_edges()

    baseline = compute_route(
        site_id=site_id,
        origin_lnglat=site.default_origin,
        dest_lnglat=site.default_destination,
        blocked_points=[],
        allow_aerial_fallback=False,
    )
    assert baseline.mode == "ground"
    assert len(baseline.coordinates) >= 5

    mid_idx = len(baseline.coordinates) // 2
    block_lng, block_lat = baseline.coordinates[mid_idx]
    invalidation = invalidate_edges_near(
        site_id=site_id,
        lng=block_lng,
        lat=block_lat,
        radius_m=60.0,
    )
    assert invalidation.invalidated_edges_count >= 1

    bypass = compute_route(
        site_id=site_id,
        origin_lnglat=site.default_origin,
        dest_lnglat=site.default_destination,
        blocked_points=[
            BlockedPoint(lng=block_lng, lat=block_lat, radius_m=60.0)
        ],
        allow_aerial_fallback=True,
    )

    assert bypass.mode == "ground"
    assert bypass.ground_reachable is True
    assert bypass.blocked_edges_count >= 1
    assert bypass.coordinates != baseline.coordinates
    # Ensure cached base graph remained completely untouched.
    assert base_graph.number_of_edges() == initial_edge_count

    # Verify no point along the computed bypass stays right at the blocked spot
    # while snapped blockage coordinates remain valid GeoJSON bounds.
    snapped_lng, snapped_lat = invalidation.snapped_blockage_lnglat
    assert -180.0 <= snapped_lng <= 180.0
    assert -90.0 <= snapped_lat <= 90.0
    min_dist_to_block = min(
        _haversine_m(lng, lat, block_lng, block_lat)
        for lng, lat in bypass.coordinates
    )
    assert min_dist_to_block > 15.0


def test_severed_bottleneck_triggers_aerial_fallback_and_raises_when_disabled() -> None:
    """Severing origin egress on flood valley triggers ~180 km/h aerial fallback."""
    site = SITE_CONFIGS["flood-response"]
    baseline = compute_route(
        site_id="flood-response",
        origin_lnglat=site.default_origin,
        dest_lnglat=site.default_destination,
        blocked_points=[],
        allow_aerial_fallback=False,
    )
    mid_lng, mid_lat = baseline.coordinates[len(baseline.coordinates) // 2]

    # Wide radius across valley road bottleneck cuts all ground connectivity.
    severe_blockage = [BlockedPoint(lng=mid_lng, lat=mid_lat, radius_m=500.0)]

    aerial = compute_route(
        site_id="flood-response",
        origin_lnglat=site.default_origin,
        dest_lnglat=site.default_destination,
        blocked_points=severe_blockage,
        allow_aerial_fallback=True,
    )

    assert aerial.mode == "aerial"
    assert aerial.ground_reachable is False
    assert aerial.blocked_edges_count >= 1
    assert aerial.coordinates[0] == site.default_origin
    assert aerial.coordinates[-1] == site.default_destination
    assert len(aerial.coordinates) >= 3

    expected_km = (
        _haversine_m(
            site.default_origin[0],
            site.default_origin[1],
            site.default_destination[0],
            site.default_destination[1],
        )
        / 1000.0
    )
    assert aerial.distance_km == pytest.approx(expected_km, rel=0.02)
    expected_eta_s = (expected_km * 1000.0) / (180.0 / 3.6)
    assert aerial.eta_seconds == pytest.approx(expected_eta_s, rel=0.02)

    with pytest.raises(RouteNotFoundError):
        compute_route(
            site_id="flood-response",
            origin_lnglat=site.default_origin,
            dest_lnglat=site.default_destination,
            blocked_points=severe_blockage,
            allow_aerial_fallback=False,
        )


def test_api_routing_sites_lists_three_canonical_offline_graphs() -> None:
    """Verify GET /api/routing/sites returns strictly the 3 canonical sites."""
    from pathlib import Path

    assert set(SITE_CONFIGS.keys()) == {
        "dubai-metro-blue",
        "mine-crisis",
        "flood-response",
    }
    graphs_dir = Path("backend/app/routing/graphs")
    assert not (graphs_dir / "metro-collapse.graphml").exists()
    with pytest.raises(UnknownSiteError):
        load_site_graph("metro-collapse")

    client = TestClient(app)
    response = client.get("/api/routing/sites")
    assert response.status_code == 200
    data = response.json()
    assert len(data) == 3
    by_id = {item["site_id"]: item for item in data}
    assert set(by_id.keys()) == {
        "mine-crisis",
        "flood-response",
        "dubai-metro-blue",
    }
    for item in data:
        assert item["node_count"] > 0
        assert item["edge_count"] > 0
        assert len(item["bbox"]) == 4


def test_api_routing_invalidate_and_route_bypass_end_to_end() -> None:
    """Verify POST /api/routing/invalidate and POST /api/routing/route offline."""
    client = TestClient(app)
    dubai = SITE_CONFIGS["dubai-metro-blue"]

    baseline_resp = client.post(
        "/api/routing/route",
        json={
            "site_id": "dubai-metro-blue",
            "origin": list(dubai.default_origin),
            "destination": list(dubai.default_destination),
            "blocked_points": [],
            "allow_aerial_fallback": False,
        },
    )
    assert baseline_resp.status_code == 200
    baseline_data = baseline_resp.json()
    assert baseline_data["mode"] == "ground"
    assert baseline_data["ground_reachable"] is True
    assert len(baseline_data["coordinates"]) >= 5

    mid_coord = baseline_data["coordinates"][len(baseline_data["coordinates"]) // 2]
    inv_resp = client.post(
        "/api/routing/invalidate",
        json={
            "site_id": "dubai-metro-blue",
            "lng": mid_coord[0],
            "lat": mid_coord[1],
            "radius_m": 60.0,
        },
    )
    assert inv_resp.status_code == 200
    inv_data = inv_resp.json()
    assert inv_data["invalidated_edges_count"] >= 1
    assert len(inv_data["blocked_edge_ids"]) == inv_data["invalidated_edges_count"]

    bypass_resp = client.post(
        "/api/routing/route",
        json={
            "site_id": "dubai-metro-blue",
            "origin": list(dubai.default_origin),
            "destination": list(dubai.default_destination),
            "blocked_points": [
                {"lng": mid_coord[0], "lat": mid_coord[1], "radius_m": 60.0}
            ],
            "allow_aerial_fallback": True,
        },
    )
    assert bypass_resp.status_code == 200
    bypass_data = bypass_resp.json()
    assert bypass_data["mode"] == "ground"
    assert bypass_data["ground_reachable"] is True
    assert bypass_data["blocked_edges_count"] >= 1
    assert bypass_data["coordinates"] != baseline_data["coordinates"]


def test_api_routing_aerial_fallback_409_and_404_errors() -> None:
    """Verify multimodal aerial fallback and 404/409 error responses via TestClient."""
    client = TestClient(app)
    flood = SITE_CONFIGS["flood-response"]

    baseline_resp = client.post(
        "/api/routing/route",
        json={
            "site_id": "flood-response",
            "origin": list(flood.default_origin),
            "destination": list(flood.default_destination),
        },
    )
    mid = baseline_resp.json()["coordinates"][
        len(baseline_resp.json()["coordinates"]) // 2
    ]

    aerial_resp = client.post(
        "/api/routing/route",
        json={
            "site_id": "flood-response",
            "origin": list(flood.default_origin),
            "destination": list(flood.default_destination),
            "blocked_points": [
                {"lng": mid[0], "lat": mid[1], "radius_m": 500.0}
            ],
            "allow_aerial_fallback": True,
        },
    )
    assert aerial_resp.status_code == 200
    aerial_data = aerial_resp.json()
    assert aerial_data["mode"] == "aerial"
    assert aerial_data["ground_reachable"] is False

    conflict_resp = client.post(
        "/api/routing/route",
        json={
            "site_id": "flood-response",
            "origin": list(flood.default_origin),
            "destination": list(flood.default_destination),
            "blocked_points": [
                {"lng": mid[0], "lat": mid[1], "radius_m": 500.0}
            ],
            "allow_aerial_fallback": False,
        },
    )
    assert conflict_resp.status_code == 409

    missing_site_resp = client.post(
        "/api/routing/invalidate",
        json={
            "site_id": "unknown-site",
            "lng": 55.35,
            "lat": 25.22,
            "radius_m": 50.0,
        },
    )
    assert missing_site_resp.status_code == 404


def test_non_aerial_staging_contingency_computes_nearest_reachable_ground_staging() -> None:
    """When aerial is disabled on a severed corridor, compute nearest ground staging path."""
    site = SITE_CONFIGS["flood-response"]
    baseline = compute_route(
        site_id="flood-response",
        origin_lnglat=site.default_origin,
        dest_lnglat=site.default_destination,
        blocked_points=[],
        allow_aerial_fallback=False,
    )
    mid_lng, mid_lat = baseline.coordinates[len(baseline.coordinates) // 2]
    severe_blockage = [BlockedPoint(lng=mid_lng, lat=mid_lat, radius_m=500.0)]

    staging = compute_route(
        site_id="flood-response",
        origin_lnglat=site.default_origin,
        dest_lnglat=site.default_destination,
        blocked_points=severe_blockage,
        allow_aerial_fallback=False,
        allow_staging_contingency=True,
    )

    assert staging.mode == "ground"
    assert staging.contingency_type == "staging_extraction"
    assert staging.ground_reachable is False
    assert staging.blocked_edges_count >= 1
    assert len(staging.coordinates) >= 2
    assert "STAGING" in staging.route_label.upper()

    origin_to_dest = _haversine_m(
        site.default_origin[0],
        site.default_origin[1],
        site.default_destination[0],
        site.default_destination[1],
    )
    staging_end = staging.coordinates[-1]
    staging_to_dest = _haversine_m(
        staging_end[0],
        staging_end[1],
        site.default_destination[0],
        site.default_destination[1],
    )
    assert staging_to_dest < origin_to_dest


def test_avoid_keywords_excludes_matching_named_edges() -> None:
    """Named road exclusions steer solver onto alternate ground corridors."""
    dubai = SITE_CONFIGS["dubai-metro-blue"]
    graph = load_site_graph("dubai-metro-blue")
    baseline = compute_route(
        site_id="dubai-metro-blue",
        origin_lnglat=dubai.default_origin,
        dest_lnglat=dubai.default_destination,
        blocked_points=[],
    )

    sample_keyword = None
    for idx in range(len(baseline.coordinates) - 1):
        p = baseline.coordinates[idx]
        inv = invalidate_edges_near("dubai-metro-blue", p[0], p[1], radius_m=25.0)
        for edge in inv.invalidated_edges:
            edge_data = graph[edge.u][edge.v][edge.key]
            name = edge_data.get("name")
            if isinstance(name, str) and len(name.strip()) >= 5:
                sample_keyword = name.strip()
                break
        if sample_keyword:
            break

    assert sample_keyword is not None
    rerouted = compute_route(
        site_id="dubai-metro-blue",
        origin_lnglat=dubai.default_origin,
        dest_lnglat=dubai.default_destination,
        blocked_points=[],
        allow_aerial_fallback=True,
        avoid_keywords=[sample_keyword],
    )
    assert rerouted.mode == "ground"
    assert rerouted.blocked_edges_count >= 1
    assert rerouted.coordinates != baseline.coordinates


def test_resolve_responder_for_route_never_mislabels_ground_as_helicopter() -> None:
    """Verify responder unit selection matches route mode and contingency type."""
    from backend.app.agents.tools import resolve_responder_for_route

    unit_ground, label_ground = resolve_responder_for_route(
        "flood-response", "ground", "none"
    )
    assert "helicopter" not in label_ground.lower()
    assert "air-1" not in unit_ground.lower()

    unit_stg, label_stg = resolve_responder_for_route(
        "flood-response", "ground", "staging_extraction"
    )
    assert "helicopter" not in label_stg.lower()
    assert "staging" in label_stg.lower() or "swift-water" in label_stg.lower()
    assert unit_stg

    unit_air, label_air = resolve_responder_for_route(
        "flood-response", "aerial", "aerial_fallback"
    )
    assert "helicopter" in label_air.lower()
    assert unit_air == "AIR-1"


def test_deduplicate_blocked_points_merges_within_30m_keeping_larger_radius() -> None:
    """Points within 30m collapse into one point retaining the largest radius_m."""
    from backend.app.routing.solver import deduplicate_blocked_points

    pts = [
        BlockedPoint(lng=55.38500, lat=25.19900, radius_m=120.0),
        # ~11m northeast with smaller radius -> merged, keeps 120m
        BlockedPoint(lng=55.38508, lat=25.19906, radius_m=75.0),
        # ~14m southwest with larger radius -> merged, upgrades to 180m
        BlockedPoint(lng=55.38492, lat=25.19894, radius_m=180.0),
        # ~1.5km away -> kept distinct
        BlockedPoint(lng=55.40000, lat=25.20500, radius_m=95.0),
    ]
    deduped = deduplicate_blocked_points(pts, merge_distance_m=30.0)
    assert len(deduped) == 2
    assert deduped[0].radius_m == 180.0
    assert deduped[1].radius_m == 95.0


def test_penalized_edges_forces_distinct_corridors_on_dubai_metro() -> None:
    """Applying 8x middle-60% edge penalty forces distinct corridors across replans."""
    dubai = SITE_CONFIGS["dubai-metro-blue"]
    route1 = compute_route(
        site_id="dubai-metro-blue",
        origin_lnglat=dubai.default_origin,
        dest_lnglat=dubai.default_destination,
        blocked_points=[],
    )
    assert len(route1.edge_keys) >= 5

    route2 = compute_route(
        site_id="dubai-metro-blue",
        origin_lnglat=dubai.default_origin,
        dest_lnglat=dubai.default_destination,
        blocked_points=[],
        penalized_edges=route1.edge_keys,
    )
    assert route2.mode == "ground"
    assert route2.edge_keys != route1.edge_keys
    assert route2.coordinates != route1.coordinates

    route3 = compute_route(
        site_id="dubai-metro-blue",
        origin_lnglat=dubai.default_origin,
        dest_lnglat=dubai.default_destination,
        blocked_points=[],
        penalized_edges=[route1.edge_keys, route2.edge_keys],
    )
    assert route3.mode == "ground"
    assert route3.edge_keys != route2.edge_keys
    assert route3.edge_keys != route1.edge_keys


def test_extract_edge_coordinates_handles_forward_reversed_shapely_and_missing_geometry() -> None:
    """Verify edge geometry extraction orients u->v, handles Shapely, and falls back."""
    import networkx as nx
    from shapely.geometry import LineString

    from backend.app.routing.solver import extract_edge_coordinates

    graph = nx.MultiDiGraph()
    graph.add_node(1, x=55.350, y=25.220)
    graph.add_node(2, x=55.360, y=25.220)
    graph.add_node(3, x=55.370, y=25.220)
    graph.add_node(4, x=55.380, y=25.220)

    graph.add_edge(
        1,
        2,
        key=0,
        geometry="LINESTRING (55.35 25.22, 55.353 25.224, 55.357 25.222, 55.36 25.22)",
    )
    # Intentionally stored reversed (node 3 -> node 2)
    graph.add_edge(
        2,
        3,
        key=0,
        geometry="LINESTRING (55.37 25.22, 55.366 25.217, 55.363 25.218, 55.36 25.22)",
    )
    # No geometry attribute -> straight node-to-node fallback
    graph.add_edge(3, 4, key=0)
    # Shapely LineString stored in reverse -> oriented 1 -> 4
    graph.add_edge(
        1,
        4,
        key=0,
        geometry=LineString([(55.380, 25.220), (55.365, 25.225), (55.350, 25.220)]),
    )
    # Malformed WKT -> straight fallback
    graph.add_edge(4, 1, key=0, geometry="LINESTRING EMPTY")

    assert extract_edge_coordinates(graph, 1, 2, 0) == (
        (55.350, 25.220),
        (55.353, 25.224),
        (55.357, 25.222),
        (55.360, 25.220),
    )
    assert extract_edge_coordinates(graph, 2, 3, 0) == (
        (55.360, 25.220),
        (55.363, 25.218),
        (55.366, 25.217),
        (55.370, 25.220),
    )
    assert extract_edge_coordinates(graph, 3, 4, 0) == (
        (55.370, 25.220),
        (55.380, 25.220),
    )
    assert extract_edge_coordinates(graph, 1, 4, 0) == (
        (55.350, 25.220),
        (55.365, 25.225),
        (55.380, 25.220),
    )
    assert extract_edge_coordinates(graph, 4, 1, 0) == (
        (55.380, 25.220),
        (55.350, 25.220),
    )


def test_compute_route_orients_reversed_linestring_and_deduplicates_junctions(
    tmp_path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """compute_route must stitch forward, reversed, and fallback edges without duplicate junctions."""
    import networkx as nx

    from backend.app.routing.sites import SiteConfig

    graph = nx.MultiDiGraph()
    graph.add_node(1, x=55.350, y=25.220)
    graph.add_node(2, x=55.360, y=25.220)
    graph.add_node(3, x=55.370, y=25.220)
    graph.add_node(4, x=55.380, y=25.220)

    # Forward WKT curve 1 -> 2
    graph.add_edge(
        1,
        2,
        key=0,
        length=1000.0,
        speed_kph=60.0,
        travel_time=60.0,
        geometry="LINESTRING (55.35 25.22, 55.353 25.224, 55.357 25.222, 55.36 25.22)",
    )
    # Reversed WKT curve stored 3 -> 2 for directed edge 2 -> 3
    graph.add_edge(
        2,
        3,
        key=0,
        length=1000.0,
        speed_kph=60.0,
        travel_time=60.0,
        geometry="LINESTRING (55.37 25.22, 55.366 25.217, 55.363 25.218, 55.36 25.22)",
    )
    # Edge 3 -> 4 without geometry falls back cleanly to (3 -> 4)
    graph.add_edge(
        3,
        4,
        key=0,
        length=1000.0,
        speed_kph=60.0,
        travel_time=60.0,
    )
    # Return edges so all 4 nodes form one strongly connected component
    graph.add_edge(4, 3, key=0, length=5000.0, speed_kph=30.0, travel_time=600.0)
    graph.add_edge(3, 2, key=0, length=5000.0, speed_kph=30.0, travel_time=600.0)
    graph.add_edge(2, 1, key=0, length=5000.0, speed_kph=30.0, travel_time=600.0)

    graphml_path = tmp_path / "synthetic-curve.graphml"
    nx.write_graphml(graph, graphml_path)

    test_site_id = "synthetic-curve-test"
    fake_cfg = SiteConfig(
        site_id=test_site_id,
        name="Synthetic Curve Graph",
        bbox=(55.34, 25.21, 55.39, 25.23),
        network_type="drive",
        custom_filter=None,
        default_origin=(55.350, 25.220),
        default_destination=(55.380, 25.220),
        default_hazard_point=(55.365, 25.218),
    )
    monkeypatch.setattr(fake_cfg.__class__, "graph_path", property(lambda self: graphml_path if self.site_id == test_site_id else SiteConfig.graph_path.fget(self)))
    monkeypatch.setitem(SITE_CONFIGS, test_site_id, fake_cfg)
    clear_graph_cache()
    try:
        route = compute_route(
            site_id=test_site_id,
            origin_lnglat=(55.350, 25.220),
            dest_lnglat=(55.380, 25.220),
            blocked_points=[],
            allow_aerial_fallback=False,
        )
    finally:
        clear_graph_cache()

    assert route.edge_keys == ((1, 2, 0), (2, 3, 0), (3, 4, 0))
    assert route.coordinates == [
        (55.350, 25.220),
        (55.353, 25.224),
        (55.357, 25.222),
        (55.360, 25.220),
        (55.363, 25.218),
        (55.366, 25.217),
        (55.370, 25.220),
        (55.380, 25.220),
    ]


@pytest.mark.parametrize(
    "site_id",
    ["mine-crisis", "flood-response", "dubai-metro-blue"],
)
def test_real_offline_graphs_preserve_dense_curved_edge_geometry(
    site_id: str,
) -> None:
    """Real GraphML routes emit dense intermediate road vertices without duplicate junctions."""
    cfg = SITE_CONFIGS[site_id]
    graph = load_site_graph(site_id)
    route = compute_route(
        site_id=site_id,
        origin_lnglat=cfg.default_origin,
        dest_lnglat=cfg.default_destination,
        blocked_points=[],
        allow_aerial_fallback=False,
    )

    # Dense curved geometry has strictly more vertices than straight node-to-node edges
    assert len(route.coordinates) > len(route.edge_keys) + 1
    first_u = route.edge_keys[0][0]
    last_v = route.edge_keys[-1][1]
    assert route.coordinates[0] == (graph.nodes[first_u]["x"], graph.nodes[first_u]["y"])
    assert route.coordinates[-1] == (graph.nodes[last_v]["x"], graph.nodes[last_v]["y"])
    for idx in range(len(route.coordinates) - 1):
        assert route.coordinates[idx] != route.coordinates[idx + 1]


def test_terrain_calibrated_emergency_speed_bounds() -> None:
    """Each active site enforces terrain-realistic road speed bounds and physics-consistent ETAs."""
    clear_graph_cache()
    expectations = {
        "dubai-metro-blue": (35.0, 85.0),
        "mine-crisis": (15.0, 40.0),
        "flood-response": (15.0, 36.0),
    }
    for site_id, (min_avg_kph, max_avg_kph) in expectations.items():
        cfg = SITE_CONFIGS[site_id]
        route = compute_route(
            site_id=site_id,
            origin_lnglat=cfg.default_origin,
            dest_lnglat=cfg.default_destination,
            blocked_points=[],
            allow_aerial_fallback=False,
        )
        avg_kph = route.distance_km / (route.eta_seconds / 3600.0)
        assert min_avg_kph <= avg_kph <= max_avg_kph, (
            f"{site_id} avg speed {avg_kph:.2f} km/h outside [{min_avg_kph}, {max_avg_kph}]"
        )
        graph = load_site_graph(site_id)
        for u, v, k, data in graph.edges(keys=True, data=True):
            assert float(data["speed_kph"]) <= max_avg_kph
            expected_tt = max(float(data["length"]) / (float(data["speed_kph"]) / 3.6), 0.01)
            assert float(data["travel_time"]) == pytest.approx(expected_tt, rel=0.02)


def test_api_site_topology_returns_clean_road_graph_and_404_on_unknown() -> None:
    """Verify GET /api/sites/{site_id}/topology returns real nodes/edges and 404 for unknown sites."""
    client = TestClient(app)

    resp = client.get("/api/sites/mine-crisis/topology")
    assert resp.status_code == 200
    payload = resp.json()

    assert payload["site_id"] == "mine-crisis"
    assert len(payload["bbox"]) == 4
    west, south, east, north = payload["bbox"]
    assert west < payload["center"][0] < east
    assert south < payload["center"][1] < north

    nodes = payload["nodes"]
    edges = payload["edges"]
    assert len(nodes) == 152
    assert len(edges) >= 150

    node_ids = {n["id"] for n in nodes}
    assert len(node_ids) == len(nodes)
    for node in nodes:
        assert (west - 0.02) <= node["lon"] <= (east + 0.02)
        assert (south - 0.02) <= node["lat"] <= (north + 0.02)

    for edge in edges:
        assert edge["u"] in node_ids
        assert edge["v"] in node_ids
        assert len(edge["coords"]) >= 2
        assert edge["length_m"] > 0.0
        assert isinstance(edge["highway"], str)
        assert len(edge["highway"]) > 0
        assert not edge["highway"].startswith("[")
        for lng, lat in edge["coords"]:
            assert (west - 0.02) <= lng <= (east + 0.02)
            assert (south - 0.02) <= lat <= (north + 0.02)

    missing_resp = client.get("/api/sites/nonexistent-site/topology")
    assert missing_resp.status_code == 404


def test_engineered_mine_spiral_keeps_edges_inside_rim_and_pivots_east_switchback() -> None:
    """Mine haul graph keeps all roads inside pit rim, enforces <=10.5% grade, and detours East Switchback."""
    clear_graph_cache()
    mine = SITE_CONFIGS["mine-crisis"]
    graph = load_site_graph("mine-crisis")

    import math

    anchor_lng, anchor_lat = 76.5515, 15.0905
    pit_lng, pit_lat = 76.54372, 15.08170
    cos_lat = math.cos(math.radians(anchor_lat))
    pit_x = (pit_lng - anchor_lng) * math.radians(1.0) * 6371000.0 * cos_lat
    pit_z = -(pit_lat - anchor_lat) * math.radians(1.0) * 6371000.0

    for u, v, k, data in graph.edges(keys=True, data=True):
        ux = (graph.nodes[u]["x"] - anchor_lng) * math.radians(1.0) * 6371000.0 * cos_lat
        uz = -(graph.nodes[u]["y"] - anchor_lat) * math.radians(1.0) * 6371000.0
        vx = (graph.nodes[v]["x"] - anchor_lng) * math.radians(1.0) * 6371000.0 * cos_lat
        vz = -(graph.nodes[v]["y"] - anchor_lat) * math.radians(1.0) * 6371000.0
        for px, pz in ((ux, uz), (vx, vz)):
            rx = (px - pit_x) / 1.14
            rz = (pz - pit_z) / 0.92
            base_r = math.hypot(rx, rz)
            th = math.atan2(rz, rx) if base_r > 1e-6 else 0.0
            facet = 1.0 + 0.055 * math.cos(6 * th - 0.55) + 0.028 * math.cos(10 * th + 0.85) + 0.032 * math.sin(3 * th + 0.9)
            assert base_r * facet <= 1700.0

        grade = abs(float(graph.nodes[v]["elev_m"]) - float(graph.nodes[u]["elev_m"])) / max(float(data["length"]), 1.0)
        assert grade <= 0.105, f"Edge {data.get('name')} exceeded 10.5% haul grade ({grade*100:.2f}%)"

    baseline = compute_route(
        site_id="mine-crisis",
        origin_lnglat=mine.default_origin,
        dest_lnglat=mine.default_destination,
        blocked_points=[],
        allow_aerial_fallback=False,
    )
    assert 4.8 <= baseline.distance_km <= 5.8
    baseline_names = {str(graph[u][v][k].get("name")) for u, v, k in baseline.edge_keys}
    assert "West Spiral Haul Ramp" in baseline_names

    bypass = compute_route(
        site_id="mine-crisis",
        origin_lnglat=mine.default_origin,
        dest_lnglat=mine.default_destination,
        blocked_points=[
            BlockedPoint(
                lng=mine.default_hazard_point[0],
                lat=mine.default_hazard_point[1],
                radius_m=95.0,
            )
        ],
        allow_aerial_fallback=False,
    )
    assert 5.5 <= bypass.distance_km <= 6.5
    assert bypass.distance_km > baseline.distance_km
    bypass_names = {str(graph[u][v][k].get("name")) for u, v, k in bypass.edge_keys}
    assert "East Switchback Emergency Ramp" in bypass_names
    assert "West Spiral Haul Ramp" not in bypass_names

    avoid_west = compute_route(
        site_id="mine-crisis",
        origin_lnglat=mine.default_origin,
        dest_lnglat=mine.default_destination,
        blocked_points=[],
        avoid_keywords=["west spiral"],
        allow_aerial_fallback=False,
    )
    avoid_names = {str(graph[u][v][k].get("name")) for u, v, k in avoid_west.edge_keys}
    assert "East Switchback Emergency Ramp" in avoid_names
    assert "West Spiral Haul Ramp" not in avoid_names




