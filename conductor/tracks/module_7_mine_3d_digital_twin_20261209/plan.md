# Implementation Plan: Module 7 — Procedural Three.js 3D Digital Twin for Open-Cast Iron Ore Mine

> **Track ID:** `module_7_mine_3d_digital_twin_20261209`  
> **Branch:** `dubai-mvp`  
> **Specification:** [spec.md](./spec.md)  
> **Workflow:** [../../workflow.md](../../workflow.md)

---

## Phase 1: Topology Endpoint, Static Fallback & Reversible 3D Projection Math (TDD)

- [x] Task: Expose `GET /api/sites/{site_id}/topology` Backend Endpoint (`routing.py`, `solver.py`, `schemas/routing.py`, `main.py`) [58a71d2]
  - [x] Write failing tests in `backend/tests/test_routing.py` verifying `GET /api/sites/mine-crisis/topology` returns `200`, `304` nodes, `>= 390` deduplicated undirected road edges with valid multi-point coordinates inside Sandur bounds, normalized scalar `highway` strings, and `404 Not Found` for unknown `site_id` (`Red`)
  - [x] Add `TopologyNode`, `TopologyEdge`, `SiteTopologyResponse` (`ConfigDict(extra="forbid")`) in `backend/app/schemas/routing.py`, `get_site_topology()` in `backend/app/routing/solver.py`, and `sites_router = APIRouter(prefix="/api/sites", tags=["routing"])` in `backend/app/routers/routing.py` wired into `create_app()` in `backend/app/main.py` (`Green`)

- [x] Task: Install Three.js, Generate Static Fallback Topology & Implement Reversible Projection Math (`package.json`, `tech-stack.md`, `mineTopologyFallback.ts`, `mine3dProjection.ts`) [e1d866f]
  - [x] Write failing Vitest unit tests in `src/utils/mine3dProjection.test.ts` and `src/services/riskEngineApi.test.ts` covering:
    - WGS84 <-> 3D round-trip precision (`worldToLonLat(lonLatToWorldXZ(lon, lat))` within `< 0.00001°`), `-z = North` / `+x = East` orientation invariants
    - `sampleMineElevation(x, z)` deterministic terrace stepping (pit floor at `Sector 4` monotonically lower than `Medical HQ` outer ridge)
    - `MINE_TOPOLOGY_FALLBACK` structural & bounds invariants (`304` nodes, `398` edges)
    - `fetchSiteTopology` REST fetch + HTTP `404` `RiskEngineApiError` normalization (`Red`)
  - [x] Install `three` and `@types/three`, document Three.js addition in `conductor/tech-stack.md`, extract `src/scenarios/mineTopologyFallback.ts` directly from `mine-crisis.graphml`, add topology types + `fetchSiteTopology` (`protocol.ts`, `riskEngineApi.ts`), and implement pure `src/utils/mine3dProjection.ts` helpers (`Green`)

- [x] Task: Phase 1 Verification & Checkpoint [checkpoint: e1d866f] (Refer to `../../workflow.md` — backend `pytest`, Vitest projection/client tests, `tsc --noEmit`)

---

## Phase 2: Shared Map HUD Refactor & Procedural Three.js 3D Digital Twin (TDD)

- [x] Task: Extract Shared Corner-Safe HUD Overlays (`src/components/MapHudOverlays.tsx`, `src/components/GISMap.tsx`) [0153188]
  - [x] Write/run component structure checks ensuring `SlopeDisplacementPanel`, `SYS.COORD`, `CITIZEN INTEL` + `AUTO FEED`, `MARK CORRIDOR HAZARD`, `map-district-badge`, `PlaybackControls`, and `guided-status-banner` retain exact `data-testid`s and non-overlapping coordinates at `1280x580` (`Red`/`Refactor`)
  - [x] Extract shared HUD controls cleanly into `src/components/MapHudOverlays.tsx` with a customizable `topLeftControls` slot and keep `GISMap.tsx` 100% functionally identical for `dubai-metro-blue` and `flood-response` (`Green`)

- [x] Task: Build Procedural Three.js 3D Digital Twin & Wire Conditional Mount (`src/components/Mine3DTwin.tsx`, `src/components/CommandCenter.tsx`) [5fc5ad7]
  - [x] Write failing unit/behavior tests in `src/components/Mine3DTwin.test.ts` covering route spline/arc interpolation, drag-vs-click raycast threshold (`< 6px`), strict 5-color Dune material palette constants (zero green/cyan hexes), and full scene geometry/material/renderer `.dispose()` teardown (`Red`)
  - [x] Implement `src/components/Mine3DTwin.tsx`:
    - Procedural terraced open-pit terrain mesh + contour lines strictly in Bistre (`#442C1B`), Dun (`#E0D0B6`), Satin Sheen Gold (`#CC9E4C`), Seal Brown (`#6B2717`), and Cadet Gray (`#8B9EA5`)
    - Draped 3D `.graphml` road network + severed corridor edge highlights + blockage markers
    - Glowing 3D `TubeGeometry` primary (`#8B9EA5` / `#EFE4D0`) and dynamic bypass/aerial (`#CC9E4C`) routes + procedural 3D rescue vehicle (cab/chassis/beacon or twin-rotor aerial rig) synchronized to `Pause/Play` & `0.5x | 1x | 2x | 4x` with smooth braking (`STOPPED (BUFFER)`)
    - Clamped `OrbitControls` + top-left `ISOMETRIC | TOP-DOWN` and `RESET 3D VIEW` presets via `MapHudOverlays`
    - Raycast click-to-block (`MARK CORRIDOR HAZARD`), 3D `CITIZEN INTEL` pin-pick & `PIT RADIO` beacons, 3D `STUCK`/`NEWLY_DEPLOYED`/`AVOIDED` fleet/constraint markers, post-approval 3D `VHF/TETRA + DGMS + Ballari LAC` rings/beacons, `ResizeObserver` canvas scaling, complete GPU disposal, and WebGL failure fallback (`Green`)
  - [x] Wire `<Mine3DTwin />` conditionally in `src/components/CommandCenter.tsx` ONLY when `activeScenario.id === 'mine-crisis'` (`Green`)

- [x] Task: Phase 2 Verification & Checkpoint [checkpoint: 5fc5ad7] (Refer to `../../workflow.md` — `tsc --noEmit`, `npm test`, `npm run build`)

---

## Phase 3: Full-Stack Verification, Zero-Green Audit & Playwright `1280x580` E2E

- [x] Task: Automated Static, Palette, Backend & Frontend Test Gates
  - [x] Run non-test source color grep across `src/` verifying `0` hits for `emerald-`, `green-`, `teal-`, `cyan-`, `#10b981`, `#059669`, `#047857`, `#065f46`, `#34d399`, `#38bdf8`
  - [x] Run full backend `pytest` (`.\backend\.venv\Scripts\python.exe -m pytest backend\tests -v`), frontend `npm test -- --run`, `npx --no-install tsc --noEmit`, and `npm run build` — verify exit code `0`

- [x] Task: Playwright MCP Visual & Functional E2E Audit (`1280x580`) [4d91a24]
  - [x] Start temporary isolated FastAPI (`LLM_PROVIDER=mock`, temp SQLite DB) + Vite dev server and verify via Playwright MCP at `1280x580`:
    - Selecting `Open-Cast Iron Ore Mine` mounts `<canvas data-testid="mine-3d-canvas">` with zero `.leaflet-container` present, non-zero bounding box, and zero WebGL/console errors
    - Switching to `Dubai Metro Blue Line` and `Teesta Dam Glacial Flood` cleanly mounts 2D `GISMap` (`.leaflet-container` present, zero `mine-3d-canvas`) with zero console errors
    - Inside `mine-crisis` 3D view: verify zero HUD overlaps (`overlaps: []`) with Citizen Intel popover closed & open; verify `TOP-DOWN`, `ISOMETRIC`, and `RESET 3D VIEW` presets; collapse/expand `AI ENGINE LOGS` and confirm `mine-3d-canvas` width expands seamlessly
    - Trigger live workflow -> `MARK CORRIDOR HAZARD` -> click 3D canvas -> verify valid Ballari `[lng, lat]` reaches `POST /api/incidents/{id}/inject-blockage` -> `HITL-409` opens -> `REJECT & REPLAN` updates 3D corridor/fleet state -> Commander `APPROVE` automatically triggers `CorridorClearance` (`VHF/TETRA`, `DGMS`, `Ballari Police / Telecom LAC`) and renders the Dune Audit PDF
  - [x] Stop temporary servers cleanly, remove temp DB & `.playwright-mcp/` artifacts, preserve gitignored local files untouched, and re-run exit-0 verification gates

- [x] Task: Phase 3 Verification & Track Sign-Off [checkpoint: 4d91a24] (Refer to `../../workflow.md`; local commits only on `dubai-mvp`, zero `git push`)
