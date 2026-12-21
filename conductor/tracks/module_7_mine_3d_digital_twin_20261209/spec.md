# Track Specification: Module 7 — Procedural Three.js 3D Digital Twin for Open-Cast Iron Ore Mine

> **Track ID:** `module_7_mine_3d_digital_twin_20261209`  
> **Track Type:** Feature / Interactive Procedural 3D Geospatial Digital Twin & Live-Ops Parity  
> **Branch:** `dubai-mvp`  
> **Design System Constraint:** Strictly locked to the 5-color Dune production palette (`#442C1B` Bistre, `#E0D0B6` Dun, `#CC9E4C` Satin Sheen Gold, `#6B2717` Seal Brown, `#8B9EA5` Cadet Gray, plus `#F6EFE2` / `#EFE4D0` light Dun tints). **ZERO** green/emerald/teal/cyan hexes or Tailwind classes (`emerald-*`, `green-*`, `teal-*`, `cyan-*`, `#10b981`, `#059669`, `#047857`, `#065f46`, `#34d399`, `#38bdf8`), zero theme switchers, zero emojis, zero external `.glb`/`.gltf` model dependencies.

---

## 1. Overview & Architectural Scope

While Dubai Metro Blue Line (`dubai-metro-blue`) and Teesta Dam Glacial Flood (`flood-response`) operate cleanly over 2D Leaflet satellite imagery (`GISMap.tsx`), an open-pit iron ore extraction site (`mine-crisis`, Sandur Belt, Ballari) is fundamentally volumetric: slope bench terraces step downward dozens of meters toward the active pit floor (`Sector 4`), while haul roads and emergency ambulances wind along terraced rim benches. A flat top-down tile map hides bench elevation gradients, slope shear risk, and elevation separation between aerial medevac air corridors and pit-floor ground bypasses.

Module 7 introduces a procedural **Three.js 3D Digital Twin (`Mine3DTwin.tsx`)** rendered inside `CommandCenter.tsx` **exclusively when `activeScenario.id === "mine-crisis"`**, grounded directly in the real `mine-crisis.graphml` OSMnx road topology (`304` nodes, `398` deduplicated undirected edges / `2,522` curve vertices) and integrated with 100% of RiskEngine's existing backend APIs, WebSocket events, PII-safe CitizenIntel intake, HITL-409 replanning, and CorridorClearance workflows. `dubai-metro-blue` and `flood-response` remain strictly untouched on 2D `GISMap.tsx`.

---

## 2. Functional Requirements

### 2.1 Real `.graphml` Topology API, Static Fallback & Reversible WGS84 <-> 3D Projection

1. **Backend Topology Endpoint (`backend/app/routers/routing.py`, `backend/app/main.py`, `backend/app/routing/solver.py`, `backend/app/schemas/routing.py`):**
   - Add `GET /api/sites/{site_id}/topology` via `sites_router = APIRouter(prefix="/api/sites", tags=["routing"])` in `backend/app/routers/routing.py` and mount it inside `create_app()` in `backend/app/main.py` alongside existing `/api/routing/*` routes.
   - Define Pydantic v2 schemas (`ConfigDict(extra="forbid")`) in `backend/app/schemas/routing.py`:
     - `TopologyNode`: `id: str`, `lon: float`, `lat: float`
     - `TopologyEdge`: `u: str`, `v: str`, `coords: list[GeoJsonLngLat]`, `length_m: float`, `highway: str`
     - `SiteTopologyResponse`: `site_id: str`, `bbox: tuple[float, float, float, float]`, `center: GeoJsonLngLat`, `nodes: list[TopologyNode]`, `edges: list[TopologyEdge]`
   - Add `get_site_topology(site_id: str)` in `backend/app/routing/solver.py` reading the cached `_SiteGraphIndex`:
     - Deduplicate bidirectional directed edges `(u, v, key)` / `(v, u, key)` into canonical undirected road segments (`398` segments on `mine-crisis`) preserving full real curve coordinates from `edge_geometries`, segment `length_m`, and normalized `highway` strings (coercing list/stringified list attributes like `"['unclassified', 'residential']"` to a clean scalar class name).
     - Raise `UnknownSiteError` -> HTTP `404 Not Found` for unregistered `site_id` values.

2. **Frontend Topology Contracts & Static Fallback (`src/types/protocol.ts`, `src/services/riskEngineApi.ts`, `src/scenarios/mineTopologyFallback.ts`):**
   - Mirror `TopologyNode`, `TopologyEdge`, and `SiteTopologyResponse` in `src/types/protocol.ts` and implement `fetchSiteTopology(siteId, opts)` in `src/services/riskEngineApi.ts`.
   - Pre-extract a static JSON-typed TypeScript constant `MINE_TOPOLOGY_FALLBACK: SiteTopologyResponse` in `src/scenarios/mineTopologyFallback.ts` directly from `backend/data/graphs/mine-crisis.graphml` (`304` nodes, `398` undirected edges) so `OFFLINE DRILL` mode (or offline fallback if live fetch fails) renders the exact genuine Ballari/Sandur road geometry.

3. **Reversible WGS84 <-> 3D Tangent-Plane Projection & Procedural Pit Terrain (`src/utils/mine3dProjection.ts`):**
   - Anchor the Sandur local tangent frame on the site center (`anchor = [76.5515, 15.0905]` `[lng, lat]`) using `EARTH_RADIUS_M = 6_371_000`:
     - Forward `lonLatToWorldXZ(lon, lat, anchor)`:
       - `+x` (East, meters): `(lon - anchorLng) * DEG_TO_RAD * EARTH_RADIUS_M * cos(anchorLat * DEG_TO_RAD)`
       - `+z` (South, meters): `-(lat - anchorLat) * DEG_TO_RAD * EARTH_RADIUS_M` (so North maps cleanly to `-z` and East to `+x` in Three.js right-handed world space).
     - Exact Inverse `worldToLonLat(x, z, anchor) -> [lon, lat]` recovering WGS84 coordinates within `< 0.00001°` (`< 1.1 m` across the Sandur bbox).
   - Deterministic open-pit terraced elevation `sampleMineElevation(x, z)`:
     - Centers the elliptical open-pit excavation basin around `Sector 4` (`[76.54372, 15.08170]`), stepping cleanly upward through `6` concentric terraced iron-ore benches (`-72 m` pit floor -> discrete flat bench treads + sloped risers -> `+34 m` outer haulage rim near `Medical HQ` `[76.55904, 15.09923]` + gentle outer ridge relief).
     - Expose `lonLatToWorld3(lon, lat, yOffset = 0, anchor?)` returning `{ x, y: sampleMineElevation(x, z) + yOffset, z }` so roads, nodes, vehicles, beacons, and clearance rings drape above terrain benches without z-fighting.

---

### 2.2 Procedural Three.js 3D Digital Twin & Shared HUD Refactor

1. **Package Dependencies & Tech-Stack Governance (`package.json`, `conductor/tech-stack.md`):**
   - Install `three` and `@types/three` cleanly in `package.json`.
   - Record Three.js WebGL rendering for `mine-crisis` (zero `.glb` assets) in `conductor/tech-stack.md`.

2. **Shared Map HUD Extraction (`src/components/MapHudOverlays.tsx`, `src/components/GISMap.tsx`):**
   - Extract the corner-safe HUD overlays currently embedded inside `GISMap.tsx` — `SYS.COORD`, `SlopeDisplacementPanel` (`top-[...]` / `bottom-[64px] left-2.5`), `CitizenIntelHud` (`top-[76px] left-2.5` trigger + `AUTO FEED: OFF | ON` toggle + centered Field Report Popover), `map-district-badge` (`top-2.5 right-2.5`), `PlaybackControls` (`top-[42px] right-2.5` with `Pause/Play` & `0.5x | 1x | 2x | 4x`), `MARK CORRIDOR HAZARD` (`bottom-[144px] right-2.5`), and `guided-status-banner` (`top-[80px]`) — into a shared component `MapHudOverlays.tsx` accepting a compact `topLeftControls` slot so:
     - `GISMap.tsx` renders `SATELLITE | DARK TACTICAL` in `top-[42px] left-2.5` (identical layout, zero regressions for `dubai-metro-blue` and `flood-response`).
     - `Mine3DTwin.tsx` renders `ISOMETRIC | TOP-DOWN` + `RESET 3D VIEW` camera preset controls in the exact same `top-[42px] left-2.5` slot.

3. **Exclusive Conditional Mount (`src/components/CommandCenter.tsx`):**
   - Mount `<Mine3DTwin />` inside the center viewport frame **only when `activeScenario.id === 'mine-crisis'`**; mount `<GISMap />` for all other scenarios (`dubai-metro-blue`, `flood-response`). Ensure Leaflet NEVER mounts concurrently inside `mine-crisis`.

4. **Procedural 3D Open-Pit Scene (`src/components/Mine3DTwin.tsx`, Zero External `.glb` Files):**
   - **Renderer & Lighting:** `THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })` rendering `<canvas data-testid="mine-3d-canvas" />`, warm Bistre atmospheric background/fog (`#2E1C10` / `#442C1B`), directional Dun sun light + hemisphere Bistre/Dun ambient fill.
   - **Terraced Open-Pit Terrain Mesh:** High-resolution `PlaneGeometry` (`120x120` segments spanning Sandur mine bounds) vertex-displaced by `sampleMineElevation(x, z)` with deterministic vertex strata colors strictly from the Dune palette (`#442C1B` pit floor, `#6B2717` iron-ore bench risers, `#E0D0B6` / `#CBB99B` bench treads, `#8B9EA5` rocky outer ridges) plus crisp Bistre bench contour polylines for spatial depth.
   - **Real 3D Road Graph Layer:** Render all `398` road segments from `SiteTopologyResponse` draped cleanly at terrain `y + 1.4m` as **Cadet Gray (`#8B9EA5`)** lines with subtle Bistre/Dun junction markers. Highlight edges intersecting any active `injectedHazards` or `citizenReports` radius in **Seal Brown (`#6B2717`)** thickened overlays + 3D blockage barrier cones.
   - **3D Active Corridor Tubes & Smooth Vehicle Animation:**
     - Primary vector (`ALPHA-4`): Draped 3D `TubeGeometry` along `CatmullRomCurve3` in warm **Dun / Cadet Gray (`#8B9EA5`)** (transitions to dimmed **Seal Brown (`#6B2717`)** severed highlight when `step >= 2` or hazard hits corridor).
     - Alternate bypass / staging / aerial corridor (`step >= 3` / `step >= 4`): Smooth glowing **Satin Sheen Gold (`#CC9E4C`)** 3D `TubeGeometry` (elevated high-altitude arc `+130m` when `liveRouteMode === 'aerial'`, otherwise terrain-following `y + 2.8m`).
     - **Procedural 3D Emergency Responder(s):** Ground unit built from Three.js primitives (rescue cab, chassis, wheels, forward heading wedge, rotating Satin Sheen Gold `#CC9E4C` lightbar; plus aerial twin-rotor medevac rig when aerial contingency triggers). Animated smoothly along cumulative 3D polyline arc distance inside `requestAnimationFrame`, synchronized strictly to shared `isPlaybackPaused` and `playbackSpeed` (`0.5x`, `1x`, `2x`, `4x`), rotating smoothly to match heading + terrain grade, braking cleanly to `STOPPED (BUFFER)` ahead of hazard blockages (`step 2–3`), and advancing along the authorized bypass vector on `step >= 4` before opening `ImpactReportModal` once.
   - **Interactive Orbit Camera & View Presets:**
     - `OrbitControls` with smooth damping (`enableDamping = true`), pan/zoom enabled, and `maxPolarAngle = Math.PI * 0.45` clamping so users can never clip below ground.
     - `ISOMETRIC` (angled 3D overlook of pit benches + Medical HQ), `TOP-DOWN` (overhead tactical pitch), and `RESET 3D VIEW` controls in `top-[42px] left-2.5`.

---

### 2.3 Full Live-Ops Parity, Resize & Resource Management

1. **3D Raycast Click-to-Block (`MARK CORRIDOR HAZARD`):**
   - When `liveSession.isHazardInjectMode` is armed, pointer hover projects a `THREE.Raycaster` onto the 3D terrain mesh displaying a **Seal Brown (`#6B2717`) + Satin Sheen Gold (`#CC9E4C`)** targeting reticle locked to `y = sampleMineElevation(x, z) + 2m`.
   - Guard clicks with a `< 6px` pointer-travel threshold between `pointerdown` and `pointerup` so orbiting/panning the camera never triggers accidental blockages. Valid clicks project `(x, z)` back through `worldToLonLat(x, z)` and invoke `injectLiveBlockage(lat, lon)` -> hitting real `POST /api/incidents/{id}/inject-blockage`, severing real `.graphml` edges, triggering `HITL-409`, and drawing the updated 3D bypass corridor.

2. **3D `CITIZEN INTEL` Pin-Pick & Auto-Feed (`PIT RADIO`):**
   - When `liveSession.isCitizenPickMode` is active, hovering/clicking the 3D terrain raycasts `(x, z)` -> `worldToLonLat` -> `setPendingCitizenCoord([lat, lon])` and opens the `PIT RADIO` Field Report Popover cleanly.
   - Render verified `liveSession.citizenReports` (and `liveSession.injectedHazards`) as distinct 3D **Seal Brown (`#6B2717`)** hazard/radio beacons rising above the terrain with Bistre projected screen callout labels (`PIT RADIO` / `[BLOCKED]`), plus subtle warning disks showing exclusion `radius_m`.
   - Retain `AUTO FEED: OFF | ON` toggle wired identically to `citizenFeedAdapter.ts` (`OFF` by default, disabled for `OBSERVER` / resolved sessions).

3. **3D Fleet Status, Constraint Zones & Post-Approval `CorridorClearance`:**
   - Render projected 3D unit badges & markers for `STUCK` units (**Seal Brown `#6B2717`**), `NEWLY_DEPLOYED` units (**Satin Sheen Gold `#CC9E4C`**), and `avoidedCorridors` exclusion pylons (**Seal Brown `#6B2717`**) when plain-language `REJECT & REPLAN` updates `liveSession.fleetManifest` or `liveSession.avoidedCorridors`.
   - When Commander approves (`HITL-409` -> `corridor_clearance`), render animated **VHF/TETRA + DGMS + Ballari LAC** clearance **Cadet Gray (`#8B9EA5`)** torus/ring overlays at each `lac_sectors` coordinate along the 3D corridor plus pulsing **Satin Sheen Gold (`#CC9E4C`)** junction preemption pylons and projected `LAC-4045-*` badges.
   - Maintain crisp screen-space projected DOM badges (`worldToScreen`) for depot (`Medical HQ`), endangered sector (`Sector 4 // 17 Crew`), stopped buffer (`STOPPED (BUFFER)`), and `LAC-4045-*` markers inside a non-blocking overlay container (`pointer-events-none`) clipped cleanly inside map HUD bounds.

4. **`ResizeObserver`, Strict GPU Cleanup & WebGL Context Fallback:**
   - Observe the canvas mount container with `ResizeObserver`; update `renderer.setSize(w, h)`, `renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))`, `camera.aspect`, and `camera.updateProjectionMatrix()` seamlessly when collapsing/expanding the right `AI ENGINE LOGS` sidebar.
   - On component unmount or switching away from `mine-crisis`: cancel `requestAnimationFrame`, disconnect `ResizeObserver`, remove pointer listeners, dispose `OrbitControls`, traverse `scene` to call `.dispose()` on all `BufferGeometry`, `Material`, and `Texture` instances, and call `renderer.dispose()`.
   - Handle WebGL creation errors or `webglcontextlost` gracefully with an informative Dune-styled recovery card preserving scenario telemetry and operational triggers instead of crashing the React tree.

---

## 3. Verification & Acceptance Criteria

1. **Backend (`pytest`):**
   - `GET /api/sites/mine-crisis/topology` returns `200` with `304` nodes, `>= 390` deduplicated road edges with multi-point geometries inside Ballari bbox, normalized string `highway` labels, and `GET /api/sites/unknown-site/topology` returns `404`.
   - Existing backend `pytest` suite (`90`+ tests) stays `100%` green.
2. **Frontend Static & Unit Tests:**
   - Vitest unit tests (`src/utils/mine3dProjection.test.ts`, `src/services/riskEngineApi.test.ts`, `src/components/Mine3DTwin.test.ts`) verify:
     - Round-trip projection accuracy `< 0.00001°` across all 4 corners and pit/depot anchors.
     - Deterministic terraced `sampleMineElevation` increases radially from `Sector 4` pit floor to `Medical HQ` rim.
     - `MINE_TOPOLOGY_FALLBACK` contains `304` nodes and valid bounding coordinates.
     - `fetchSiteTopology` client handles valid JSON and HTTP `404` cleanly.
   - `npx --no-install tsc --noEmit`, `npm test -- --run`, and `npm run build` exit `0`.
   - Source color grep across non-test `src/` returns `0` forbidden matches (`emerald-`, `green-`, `teal-`, `cyan-`, `#10b981`, `#059669`, `#047857`, `#065f46`, `#34d399`, `#38bdf8`).
3. **Playwright MCP Visual & E2E Audit (`1280x580`):**
   - Against temporary isolated FastAPI (`LLM_PROVIDER=mock`, temp SQLite DB) + Vite dev server:
     - Switching to `Open-Cast Iron Ore Mine` renders `<canvas data-testid="mine-3d-canvas">` with zero `.leaflet-container` inside the DOM, non-zero dimensions, and zero console/WebGL errors.
     - Switching to `Dubai Metro Blue Line` and `Teesta Dam Glacial Flood` cleanly mounts 2D Leaflet (`GISMap`) with zero leftover Three.js canvas or memory exceptions.
     - On `mine-crisis` at `1280x580`: `overlaps: []` across all HUD panels (both with Citizen Intel closed and open), collapsing `AI ENGINE LOGS` visibly widens `mine-3d-canvas`, `TOP-DOWN` / `ISOMETRIC` / `RESET 3D VIEW` controls switch camera states cleanly, clicking `MARK CORRIDOR HAZARD` + clicking the 3D canvas invokes `POST /api/incidents/{id}/inject-blockage` with valid Ballari `[lng, lat]` coordinates triggering `HITL-409`, `REJECT & REPLAN` updates fleet/corridor state in 3D, and Commander `APPROVE` automatically triggers `CorridorClearance` (`VHF/TETRA`, `DGMS`, `Ballari Police / Telecom LAC`) and renders the Dune Audit PDF.
     - Temporary servers killed cleanly, temp DB & `.playwright-mcp/` artifacts removed, zero remote pushes.

---

## 4. Out of Scope

- Replacing 2D Leaflet maps on `dubai-metro-blue` or `flood-response` with Three.js.
- Importing external `.glb`/`.gltf` binary assets or textured third-party skyboxes.
- Server-side 3D elevation DEM tiles or terrain physics changes to the `.graphml` NetworkX solver.
