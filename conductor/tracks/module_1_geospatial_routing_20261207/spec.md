# Track Specification: Module 1 — Real Geospatial Road Graphs & Dynamic Routing Solver (`OSMnx` / `NetworkX`)

> **Track ID:** `module_1_geospatial_routing_20261207`  
> **Track Type:** Feature / Backend Geospatial Engine  
> **Branch:** `dubai-mvp`  
> **Verified Documentation Sources (Context7):** OSMnx v2 (`/websites/osmnx_readthedocs_io_en_stable`), NetworkX (`/websites/networkx_stable`)

---

## 1. Overview & Purpose

Module 1 replaces RiskEngine's future dependency on pre-plotted static waypoint arrays with a **real topological geospatial routing engine** backed by offline OpenStreetMap road graphs (`.graphml`) and dynamic edge invalidation.

All runtime routing calculations and automated `pytest` checks operate **100% offline** against pre-extracted `.graphml` road graphs saved in `backend/app/routing/graphs/`, with zero external network calls during inference or testing and zero edits to existing frontend UI components.

---

## 2. Site Coordinates & Bounding Boxes (GeoJSON `[lng, lat]` Conversion)

Frontend scenario configs (`src/scenarios/*.ts`) store coordinates in Leaflet `[lat, lng]` order. All backend modules (`fetch_graphs.py`, `solver.py`, `routers/routing.py`) strictly consume and return **GeoJSON `[lng, lat]`** coordinates:

| Site ID | Source / Corridor | Extraction BBox `(west, south, east, north)` | Primary Depot `[lng, lat]` | Hazard Sector `[lng, lat]` | Primary Disruption Point `[lng, lat]` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `mine-crisis` | `src/scenarios/mineScenario.ts` (Sandur Belt, Ballari) | `(76.5200, 15.0600, 76.5900, 15.1150)` | `[76.55904, 15.09923]` | `[76.54372, 15.08170]` | `[76.54970, 15.08999]` |
| `flood-response` | `src/scenarios/floodScenario.ts` (Teesta Stage III, Chungthang) | `(88.6150, 27.5850, 88.6700, 27.6300)` | `[88.64808, 27.61411]` | `[88.64498, 27.60202]` | `[88.64839, 27.60638]` |
| `metro-collapse` | `src/scenarios/constructionScenario.ts` (Dairy Circle, Bengaluru) | `(77.5750, 12.9180, 77.6200, 12.9580)` | `[77.60581, 12.94405]` | `[77.59542, 12.93234]` | `[77.60085, 12.93173]` |
| `dubai-metro-blue` | Dubai Metro Blue Line (Festival City / Creek / International City 1) | `(55.3400, 25.1700, 55.4200, 25.2300)` | `[55.35200, 25.22100]` | `[55.40500, 25.17600]` | `[55.37800, 25.19200]` |

---

## 3. Functional Requirements

### 3.1 Dependency Probe & Python 3.14 Fallback Strategy
- First verify inside `backend/.venv` (Python `3.14.7`, Windows amd64) whether `osmnx` (v2.x) and `networkx` install cleanly.
- **Python 3.14 Wheel Fallback Guardrail:** If `osmnx` or its native C-extension dependencies (`geopandas`, `pyproj`, `shapely`, `scikit-learn`) fail to resolve prebuilt wheels on Python 3.14 Windows, cleanly fall back to pure-Python **`networkx`** (paired with already-installed `httpx`) without blocking progress.
- Keep `backend/app/routing/solver.py` **pure NetworkX + stdlib `math` (Haversine)** so runtime graph loading, nearest-node snapping, edge distance queries, and A* solving never depend on heavy GIS C-extensions or `osmnx`/`scikit-learn` at runtime.
- Pin all resolved/newly installed backend packages in `backend/requirements.txt`.

### 3.2 Offline Graph Extraction Script (`backend/scripts/fetch_graphs.py`)
- Queries OpenStreetMap data for all 4 configured bounding boxes using:
  - **If `osmnx` is installed:** `ox.graph_from_bbox(bbox=(west, south, east, north), network_type="all", simplify=True, truncate_by_edge=True)` followed by `ox.routing.add_edge_speeds` + `ox.routing.add_edge_travel_times` + `ox.io.save_graphml`.
  - **If pure-Python fallback is active:** Queries the OSM Overpass API via `httpx` for `[out:json]` ways with `highway` tags (including `motorway`, `trunk`, `primary`, `secondary`, `tertiary`, `unclassified`, `residential`, `service`, `track`, `living_street`, `road`), constructs a weighted `networkx.MultiDiGraph` storing node `(x=lng, y=lat)` and edge `(length, speed_kph, travel_time, highway, name, oneway)` attributes, and writes `.graphml` via `nx.write_graphml(..., infer_numeric_types=True)`.
- Saves pre-built graphs to `backend/app/routing/graphs/{site_id}.graphml` for:
  - `mine-crisis.graphml`
  - `flood-response.graphml`
  - `metro-collapse.graphml`
  - `dubai-metro-blue.graphml`
- Supports CLI flags (`--site <id>`, `--all`) so individual graphs can be refreshed reproducibly.

### 3.3 Site Registry & Deterministic Solver Engine (`backend/app/routing/solver.py`)
1. **Site Registry Metadata (`SITE_CONFIGS`):** Holds `site_id`, display `name`, `bbox`, `default_origin`, `default_destination`, `default_hazard_point`, and GraphML path for all 4 sites. Unknown `site_id` raises a structured domain error (`UnknownSiteError` → HTTP `404`).
2. **Thread-Safe / Stateless Graph Loading (`load_site_graph(site_id)`):**
   - Loads `.graphml` via `nx.read_graphml(..., force_multigraph=True)` and caches the parsed base `MultiDiGraph` in memory (plus `clear_graph_cache()` helper for tests).
   - Ensures numeric attributes (`x`, `y`, `length`, `travel_time`, `speed_kph`) are normalized to `float` regardless of whether the `.graphml` came from OSMnx or Overpass fallback.
   - Never mutates the cached base graph across requests.
3. **Dynamic Edge Invalidation (`invalidate_edges_near(site_id, lng, lat, radius_m)`):**
   - Computes accurate **Haversine distance in meters** from `(lng, lat)` to every graph edge `(u, v, key)` (using point-to-segment distance across edge geometry/endpoints).
   - Returns matched `InvalidatedEdge` descriptors (`u`, `v`, `key`, `road_name`), total invalidated edge count, and the snapped `[lng, lat]` blockage coordinate of the nearest compromised point/edge.
4. **Dynamic Shortest Path & Multimodal Fallback (`compute_route(site_id, origin_lnglat, dest_lnglat, blocked_points=[], allow_aerial_fallback=True)`):**
   - Snaps `origin_lnglat` and `dest_lnglat` (in `[lng, lat]`) to the closest valid graph nodes via Haversine distance.
   - Resolves blocked edges across all `blocked_points` (`{lng, lat, radius_m}`), constructs a zero-copy read-only `nx.subgraph_view(G, filter_edge=...)` excluding every blocked `(u, v, key)` edge.
   - Solves weighted path via `nx.astar_path(view, orig_node, dest_node, heuristic=..., weight="travel_time")` where the admissible geographic heuristic equals Haversine distance divided by max ground speed (`120 km/h`), guaranteeing optimality while gracefully handling both connected bypasses and severed corridors.
   - Reconstructs full waypoint coordinates strictly in GeoJSON `[lng, lat]` (`GeoJsonLngLat`) order (prepending exact origin/snapped endpoints and edge interior geometry if present), computing total `distance_km`, `eta_seconds`, `mode="ground"`, `blocked_edges_count`, and `ground_reachable=True`.
   - **Multimodal Aerial Fallback:** If `nx.NetworkXNoPath` or disconnected start/target prevents any ground route and `allow_aerial_fallback=True`, synthesizes a direct multi-waypoint aerial corridor (`mode="aerial"`, `ground_reachable=False`) interpolated from `origin_lnglat` to `dest_lnglat` using helicopter cruise speed **`180.0 km/h`** (`50.0 m/s`), preserving `blocked_edges_count`. If `allow_aerial_fallback=False`, raises `RouteNotFoundError` (mapped to HTTP `409`).

### 3.4 FastAPI Routing Router (`backend/app/routers/routing.py` & `backend/app/schemas/routing.py`)
Mounted cleanly onto `app` in `backend/app/main.py`:
- **`GET /api/routing/sites`**: Returns metadata (`site_id`, `name`, `bbox`, `node_count`, `edge_count`, `default_origin`, `default_destination`, `default_hazard_point`) for all 4 loaded sites.
- **`POST /api/routing/invalidate`**: Accepts `InvalidateRequest { site_id, lng, lat, radius_m }`; returns `InvalidateResponse { site_id, radius_m, invalidated_edges_count, snapped_blockage_lnglat, blocked_edge_ids }`.
- **`POST /api/routing/route`**: Accepts `RouteRequest { site_id, origin, destination, blocked_points, allow_aerial_fallback }`; returns `RouteResponse` aligned directly with `RouteComputedEvent` fields (`route_id`, `route_label`, `coordinates: list[GeoJsonLngLat]`, `distance_km`, `eta_seconds`, `mode`, `blocked_edges_count`, `ground_reachable`).

### 3.5 Strict Frontend Boundary
- Zero edits to `src/store/SimContext.tsx`, `src/components/*`, `src/scenarios/*`, or `src/types/protocol.ts`.

---

## 4. Acceptance Criteria

1. Pre-built real OSM `.graphml` files for `mine-crisis`, `flood-response`, `metro-collapse`, and `dubai-metro-blue` exist in `backend/app/routing/graphs/` and pass validation checks (non-trivial connected networks covering haul/mountain/urban access roads).
2. `backend/requirements.txt` pins all new verified Python 3.14 dependencies.
3. `backend/.venv/Scripts/python -m pytest` passes all tests in `backend/tests/test_routing.py` (alongside existing `test_protocol.py` and `test_main.py`) with **zero live internet access**, proving:
   - Ground routing succeeds with valid multi-waypoint `[lng, lat]` GeoJSON paths for all 4 sites.
   - Injecting a blockage on a primary corridor midpoint forces a strictly alternate ground route avoiding every blocked edge without mutating the cached base graph.
   - Severing bottleneck/all ground edges triggers `mode="aerial"` + `ground_reachable=False` fallback (and raises `409` via API when `allow_aerial_fallback=False`).
   - `GET /api/routing/sites`, `POST /api/routing/invalidate`, and `POST /api/routing/route` pass via `TestClient` (including 404/409 error cases).
4. `npx tsc --noEmit` and `npm run build` exit `0`; zero background dev servers left running.

---

## 5. Out of Scope for Module 1

- LangGraph `StateGraph` agents, Ollama/cloud LLM prompts, or `interrupt()` HITL gates (`Module 2`).
- PostgreSQL persistence, Alembic migrations, JWT RBAC, or PII redaction (`Module 3`).
- Frontend UI refactoring (`SimContext.tsx`, `GISMap.tsx`) or Dubai Metro scenario UI config updates (`Modules 4–5`).
