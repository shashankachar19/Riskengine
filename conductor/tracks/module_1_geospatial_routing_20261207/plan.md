# Implementation Plan: Module 1 — Real Geospatial Road Graphs & Dynamic Routing Solver (`OSMnx` / `NetworkX`)

> **Track ID:** `module_1_geospatial_routing_20261207`  
> **Branch:** `dubai-mvp`  
> **Specification:** [spec.md](./spec.md)  
> **Workflow:** [../../workflow.md](../../workflow.md)

---

## Phase 1: Geospatial Dependencies, Extraction Tooling & Offline Site Graphs

- [x] Task: Install and verify Python 3.14 geospatial packages inside `backend/.venv` `e913339`
  - [x] Attempt installing `osmnx` and `networkx` inside `backend/.venv` (Python 3.14.7 Windows)
  - [x] If `osmnx` or native GIS wheels (`geopandas`, `pyproj`, `shapely`, `scikit-learn`) fail to build on Python 3.14, cleanly install pure-Python `networkx` (paired with existing `httpx`) and document the fallback decision cleanly
  - [x] Pin all new verified package versions in `backend/requirements.txt`

- [x] Task: Author canonical site registry and offline graph extraction script `e913339`
  - [x] Create `backend/app/routing/__init__.py` and `backend/app/routing/sites.py` defining exact bounding boxes `(west, south, east, north)` and GeoJSON `[lng, lat]` depot/hazard/crash anchors for `mine-crisis`, `flood-response`, `metro-collapse`, and `dubai-metro-blue`
  - [x] Create `backend/scripts/fetch_graphs.py` supporting `osmnx` v2 (`ox.graph_from_bbox(bbox=..., network_type="all")`) and a pure-Python `httpx` Overpass API fallback querying drivable + service/track/unclassified ways into weighted `networkx.MultiDiGraph` `.graphml` files
  - [x] Run `fetch_graphs.py --all` to generate real offline `backend/app/routing/graphs/{site_id}.graphml` assets for all 4 sites and verify connected graph density & coordinate containment

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: e913339]

---

## Phase 2: Stateless Routing Solver & Edge-Invalidation Engine (TDD)

- [x] Task: Write failing solver tests in `backend/tests/test_routing.py` (`Red`) `a427356`
  - [x] Add unit tests verifying `load_site_graph(site_id)` caches cleanly, coerces numeric node/edge attributes, and never mutates the cached base graph across calls
  - [x] Add tests asserting valid ground routes (`mode == "ground"`, `ground_reachable is True`, `coordinates` ordered strictly as GeoJSON `[lng, lat]` within site bounds) across all 4 real offline `.graphml` sites
  - [x] Add tests asserting `invalidate_edges_near(site_id, lng, lat, radius_m)` captures edges passing within `radius_m`, and injecting a blockage on a primary corridor midpoint forces a strictly different alternate ground path avoiding every blocked edge
  - [x] Add tests proving that severing critical bottleneck/bridge edges with `allow_aerial_fallback=True` switches cleanly to `mode == "aerial"`, `ground_reachable is False` (`~180 km/h` direct interpolated waypoints), while `allow_aerial_fallback=False` raises `RouteNotFoundError` and unknown site IDs raise `UnknownSiteError`
  - [x] Run `backend\.venv\Scripts\python -m pytest backend\tests\test_routing.py` and confirm expected failure prior to implementing `solver.py`

- [x] Task: Implement `backend/app/routing/solver.py` (`Green`) `a427356`
  - [x] Implement Haversine point-to-point distance, Haversine point-to-segment distance, nearest-node snapping, and cached base-graph loading (`load_site_graph`, `clear_graph_cache`)
  - [x] Implement `invalidate_edges_near(site_id, lng, lat, radius_m)` returning matched `(u, v, key)` edge tuples, road names, and snapped blockage coordinates
  - [x] Implement stateless `compute_route(...)` using `nx.subgraph_view` edge exclusion + `nx.astar_path` with admissible travel-time heuristic, waypoint coordinate reconstruction, and `180 km/h` aerial fallback on `NetworkXNoPath`
  - [x] Run `backend\.venv\Scripts\python -m pytest` and verify all solver tests pass offline

- [x] Task: Refactor solver helpers to conform to `conductor/code_styleguides/python.md` `a427356`
  - [x] Deduplicate Haversine/projection helpers cleanly with type hints and clear docstrings
  - [x] Re-run `backend\.venv\Scripts\python -m pytest` to confirm green suite

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: a427356]

---

## Phase 3: FastAPI Routing Endpoints, Offline Integration Suite & Verification Gate (TDD)

- [x] Task: Append failing FastAPI routing API tests to `backend/tests/test_routing.py` (`Red`) `f78b778`
  - [x] Add `TestClient` tests for `GET /api/routing/sites` confirming all 4 sites return node counts, edge counts, and bounding boxes
  - [x] Add tests for `POST /api/routing/invalidate` returning invalidated edge count and snapped `[lng, lat]` metadata
  - [x] Add tests for `POST /api/routing/route` proving baseline routing, post-blockage bypass, multimodal aerial fallback, `409` on unreachable ground with `allow_aerial_fallback=False`, and `404` on unknown site — all running with zero external HTTP calls (`monkeypatch` / offline safety verified)
  - [x] Run `backend\.venv\Scripts\python -m pytest backend\tests\test_routing.py` and confirm expected failures before creating the router

- [x] Task: Implement `backend/app/schemas/routing.py`, `backend/app/routers/routing.py`, and mount in `backend/app/main.py` (`Green`) `f78b778`
  - [x] Define Pydantic v2 request/response models reusing `GeoJsonLngLat` and `RouteMode` from `backend/app/schemas/protocol.py`
  - [x] Implement `/api/routing/sites`, `/api/routing/invalidate`, and `/api/routing/route` handlers with clean `HTTPException(404/409)` domain error mapping
  - [x] Mount `routing_router` in `backend/app/main.py` via `include_router`
  - [x] Run full `backend\.venv\Scripts\python -m pytest` suite and verify 0 failures across `test_protocol.py`, `test_main.py`, and `test_routing.py`

- [x] Task: Run final boundary audit & cross-stack verification gates `f78b778`
  - [x] Confirm zero edits to existing frontend UI/scenario/protocol files (`src/store/SimContext.tsx`, `GISMap.tsx`, `src/scenarios/*.ts`, `src/types/protocol.ts`)
  - [x] Confirm zero internet calls during `pytest` runs (`backend\.venv\Scripts\python -m pytest -v`)
  - [x] Run `npx --no-install tsc --noEmit` and `npm run build` and confirm 0 errors
  - [x] Confirm zero dev servers remain running in watch mode

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: f78b778]
