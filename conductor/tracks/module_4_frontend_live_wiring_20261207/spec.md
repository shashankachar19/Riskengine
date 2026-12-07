# Track Specification: Module 4 — Live Frontend-Backend WebSocket Bridge, Click-to-Block GIS Rerouting, Tool-Call Logs & Real HITL/Audit UI

> **Track ID:** `module_4_frontend_live_wiring_20261207`  
> **Track Type:** Feature / Full-Stack Live UI Wiring & Interactive GIS  
> **Branch:** `dubai-mvp`  
> **Verified Documentation Sources (Context7):** Leaflet (`L.map` click events, `L.polyline.setLatLngs`, `L.divIcon`, `L.circle`, `Evented.off` cleanup via `/websites/leafletjs_reference`), React 19 (`useEffect` WebSocket cleanup, `StrictMode` ref lifecycle via `/websites/react_dev_reference`)

---

## 1. Overview & Purpose

Module 4 connects the React 19 / TypeScript / Leaflet command center (`src/`) directly to the FastAPI + LangGraph 1.x + PostgreSQL backend built in Modules 0–3.

Instead of scripted `setTimeout` chains and static pre-plotted `[lat, lng]` coordinate arrays, Live Mode authenticates with signed JWTs, streams multi-agent thoughts and timed `TOOL_CALL` traces in real time over WebSocket, visualizes backend-solved OpenStreetMap routes on the dark-filtered Leaflet map, enables **arbitrary map click-to-block live rerouting** (`INJECT LIVE HAZARD`), presents interactive **Protocol HITL-409** approval/reject-and-replan controls, enforces verifiable **`COMMANDER` vs `OBSERVER` RBAC**, and populates **ImpactReportModal** + printable PDF audits from real database records — while preserving `?demo=offline` and graceful health-check auto-fallback for zero-backend static demos.

---

## 2. Functional Requirements

### 2.1 Coordinate Converters & Typed Backend Client (`src/utils/geo.ts`, `src/services/riskEngineApi.ts`)

1. **Coordinate Safety Utilities (`src/utils/geo.ts`):**
   - Pure, finite-number-validated helpers converting between backend GeoJSON `[lng, lat]` (`GeoJsonLngLat`) and Leaflet `[lat, lng]` (`LeafletLatLng`):
     - `geoJsonToLeaflet([lng, lat]) -> [lat, lng]`
     - `leafletToGeoJson([lat, lng]) -> [lng, lat]`
     - `geoJsonPolylineToLeaflet(coords)` / `leafletPolylineToGeoJson(coords)`
     - `polylineMidpoint(coords)` returning the interior midpoint `[lat, lng]` of an active corridor for 1-click cascading failure injection.

2. **Typed Backend REST & WebSocket Adapter (`src/services/riskEngineApi.ts`):**
   - Reads `VITE_API_BASE_URL` (default `http://localhost:8000`) and `VITE_WS_BASE_URL` (default `ws://localhost:8000`) safely across both Vite browser runtime and Node/Vitest test environments.
   - Normalizes non-2xx HTTP responses into typed `RiskEngineApiError(message, status, detail, payload)` (carrying exact HTTP status e.g. `401`, `403`, `404`, `409` so UI surfaces genuine RBAC errors cleanly).
   - Endpoints & socket client strictly typed against `src/types/protocol.ts`:
     - `checkHealth(signal?)` -> `GET /api/health`
     - `fetchDemoToken(role, tenantId, username)` -> `POST /api/auth/demo-token`
     - `createIncident(token, siteId)` -> `POST /api/incidents`
     - `triggerIncident(token, incidentId, payload?)` -> `POST /api/incidents/{id}/trigger`
     - `injectBlockage(token, incidentId, payload)` -> `POST /api/incidents/{id}/inject-blockage`
     - `submitHitlDecision(token, incidentId, decision, commanderNote)` -> `POST /api/incidents/{id}/hitl`
     - `fetchAuditReport(token, incidentId)` -> `GET /api/incidents/{id}/audit`
     - `connectIncidentSocket(incidentId, token, handlers)` -> `WS /ws/incidents/{id}?token=<jwt>` validating incoming JSON events cleanly and returning a deterministic `{ sendEvent, close }` handle.
   - Export matching `RoutePayloadResponse` and `IncidentStateResponse` interfaces cleanly inside `src/types/protocol.ts`.

### 2.2 Dual-Mode State Orchestrator (`src/store/SimContext.tsx`)

1. **Mode Resolution & Graceful Offline Fallback:**
   - Honors `?demo=offline` URL query param to start cleanly in `'offline'` simulation mode.
   - Otherwise calls `checkHealth()` (2.5s `AbortController` timeout): if healthy, activates `'live'` mode (`llmProvider` displayed); if unreachable, degrades gracefully to `'offline'` mode without blocking scenario usage.
   - Exposes `engineMode: 'live' | 'offline'`, `authRole: AuthRole`, `switchRole(role)`, `liveSession` metadata (`incidentId`, `livePrimaryRoute`, `liveAlternateRoute`, `liveRouteMode`, `injectedHazards`, `liveProposal`, `liveAuditReport`, `piiRedactionsCount`, `replanCount`, `isHazardInjectMode`, `toggleHazardInjectMode`, `injectLiveBlockage`, `submitLiveHitlDecision`, `rbacBanner` error state).

2. **Live Mode Orchestration Lifecycle (Zero `setTimeout` Chains):**
   - Guards all async transitions with epoch/abort refs (`StrictMode`-safe React 19 cleanup; closing prior WebSocket before starting a new incident on `selectScenario`, `resetSimulation`, `returnToHome`, or `switchRole`).
   - On scenario initialization in Live Mode: acquires JWT for active role (`COMMANDER` default in fixed demo tenant `tenant-riskengine-live`), creates backend incident (`POST /api/incidents` — falling back cleanly if initial role was switched, or keeping `COMMANDER` during `createIncident` and allowing `switchRole('OBSERVER')` mid-incident to demonstrate RBAC), converts backend `primary_route` to `[lat, lng]`, and connects `WS /ws/incidents/{id}?token=<jwt>`.
   - Real-time WS Event Reducer:
     - `TELEMETRY_BREACH`: updates sector status/crew alerts (`step >= 1`, `siteStatus: 'INCIDENT'`).
     - `AGENT_THOUGHT`: appends structured thought entry (`Perception`, `RiskAnalyst`, `RouteNavigator`, `FleetDispatcher`, `AuditSafety`) to `visibleLogs` + sets status label cleanly.
     - `TOOL_CALL`: appends structured `TOOL_CALL` card metadata (`tool_name`, `args_summary`, `result_summary`, `latency_ms`) to logs and increments live tool counter.
     - `ROUTE_COMPUTED`: swaps `liveAlternateRoute` (and `liveRouteMode: 'ground' | 'aerial'`, `blockedEdgesCount`), updates `routeLabel`, halts primary responder if blockage present.
     - `HITL_REQUIRED`: stores `HITL-409` `proposal_summary` & `primary_vs_alternate_delta`, transitions `siteStatus: 'AWAITING_APPROVAL'`, sets `step = 3`, opens `ApprovalModal`.
     - `HITL_DECISION`: logs commander action (`approve` / `reject_replan`).
     - `DISPATCH_CONFIRMED`: dispatches backup unit / helicopter along `liveAlternateRoute`, sets `step = 4`, closes `ApprovalModal`.
     - `INCIDENT_RESOLVED`: marks `siteStatus: 'RESOLVED'`, triggers `fetchAuditReport(token, incidentId)` to hydrate `liveAuditReport`, and shows measured KPIs in `ImpactReportModal`.
     - `ERROR`: appends recoverable error log and surfaces RBAC `FORBIDDEN_ROLE` banner cleanly without hanging `isProcessing`.
   - Step transitions in Live Mode:
     - Step `0 -> 1` (`DETECT ANOMALY` / trigger): invokes `triggerIncident(token, incidentId, { blocked_points: [] })` to start live telemetry & route evaluation.
     - Step `1 -> 2` (`DEPLOY PRIMARY RESPONDER`): updates UI step to `2` animating primary unit en route along `livePrimaryRoute`.
     - Step `2 -> 3` (`SIMULATE CASCADING FAILURE` CTA or map click): invokes `injectBlockage` on clicked `[lng, lat]` or `polylineMidpoint(livePrimaryRoute)` (using `radiusM = 500` on `flood-response` to sever valley bridge connectivity and trigger real `mode="aerial"` fallback, and `120m` elsewhere).
   - **RBAC Switching & Toast Feedback:** Calling `switchRole('OBSERVER')` re-mints an `OBSERVER` JWT for the same tenant and reconnects WS read-only; if the user clicks trigger, hazard inject, `[ AUTHORIZE DYNAMIC REPLAN ]`, or `[ REJECT & REPLAN ]`, the frontend STILL dispatches the real backend request (or lets backend reject it) and catches HTTP `403` / WS `FORBIDDEN_ROLE` to render a crisp floating non-blocking **RBAC Access Denied Banner** proving live server-side enforcement.

### 2.3 Interactive Live GIS Map (`src/components/GISMap.tsx`)

- Preserves the exact dark-filtered OSM map styling, custom SVG markers, sonar hazard rings, and collapsible `SlopeDisplacementPanel` (`SHRINK` / `EXPAND`).
- Registers imperative Leaflet `L.map.on('click', handler)` listener cleanly inside a React 19 `useEffect` with symmetrical `map.off('click', handler)` teardown (`StrictMode`-safe map cleanup as well).
- Adds a floating **`INJECT LIVE HAZARD`** toggle button (bottom-right above zoom controls or top-center controls in Live Mode once mission starts): when active, switches map container to `cursor-crosshair`, prompts click coordinates, drops a real hazard circle + crash pin, freezes primary responder before hazard, and triggers `injectLiveBlockage(lat, lng, ...)`.
- Renders backend-solved `livePrimaryRoute` and `liveAlternateRoute` polylines cleanly:
  - `mode === 'ground'`: emerald dashed animated bypass polyline (`#10b981`) + backup ground unit animation.
  - `mode === 'aerial'`: cyan/sky aerial extraction vector (`#06b6d4`, tighter aerial dashes) + `AIR CORRIDOR // 180 KM/H` pill + helicopter animation.

### 2.4 Upgraded UI Components (`CommandLog.tsx`, `ApprovalModal.tsx`, `Header.tsx`, `ImpactReportModal.tsx`, `HoverBottomNav.tsx`)

1. **`src/components/CommandLog.tsx`:**
   - Renders streamed `AGENT_THOUGHT` rows alongside structured **`TOOL_CALL` cards** showing `tool_name` pill, `latency_ms` metric badge, `args_summary`, and `result_summary`, plus a compact PII Firewall badge when `piiRedactionsCount > 0` or `[PII_` redaction tokens appear.
2. **`src/components/ApprovalModal.tsx`:**
   - Displays real backend `HITL-409` fields in Live Mode (`replanCount`, `mode`, `distance_delta_km`, `eta_delta_seconds`, `blockedEdgesCount`, `proposal_summary`, `safety_notes`).
   - Adds tactical directive input (`commanderNote`) forwarded to backend on either decision.
   - Exposes BOTH **`[ REJECT & REPLAN ]`** (`reject_replan`) and **`[ AUTHORIZE DYNAMIC REPLAN ]`** (`approve`), plus a visible `OBSERVER` RBAC lock notice when `authRole === 'OBSERVER'`.
3. **`src/components/Header.tsx`:**
   - Adds a compact status pill (`LIVE AGENT` vs `OFFLINE SIM`) and interactive **`COMMANDER` / `OBSERVER`** role toggle pill styled seamlessly in the `#F4F1EA` frosted aesthetic.
4. **`src/components/ImpactReportModal.tsx`:**
   - When `liveAuditReport` is present, renders measured DB audit values (`audit_id`, `compliance_authority`, `response_time_s`, `replan_latency_s`, `tool_calls_count`, `pii_redactions_count`), chronological **Agent Tool Execution Traces**, and **HITL-409 Commander Decision Audit Trail** inside BOTH the modal and `handleDownloadPDF()` HTML print template.

### 2.5 Boundaries, Unit Tests & Live End-to-End Verification

- **Scenario 4 Boundary:** Do NOT add `dubai-metro-blue` to `src/scenarios/index.ts` or `ALL_SCENARIOS` in Module 4 (reserved for Module 5).
- **Automated Frontend Tests:** Configure lightweight `vitest` unit test suite (`src/utils/geo.test.ts` & `src/services/riskEngineApi.test.ts`) testing `[lng, lat] <-> [lat, lng]` coordinate conversions, polyline transforms, API client URL/auth header/error handling, and WebSocket cleanup.
- **Live End-to-End Integration Check:** During Phase 3 implementation, verify the live React UI against a temporarily started local FastAPI + Vite pair (via Playwright headless script / Playwright MCP, then cleanly shut down both servers) proving real WS streaming, click-to-block rerouting, `reject_replan` -> `approve`, and DB audit rendering.

---

## 3. Acceptance Criteria

1. `src/utils/geo.ts` and `src/services/riskEngineApi.ts` compile under TypeScript strict mode (`npx --no-install tsc --noEmit`) and pass all unit tests in `npm test` (`vitest run`).
2. `SimContext.tsx`, `GISMap.tsx`, `CommandLog.tsx`, `ApprovalModal.tsx`, `ImpactReportModal.tsx`, `Header.tsx`, and `HoverBottomNav.tsx` support full Live Agent mode AND seamless `?demo=offline` fallback with zero `setTimeout` queues in live execution.
3. End-to-end check confirms live FastAPI backend communication: create incident -> trigger/stream `TOOL_CALL` cards -> inject hazard -> `reject_replan` loop -> `approve` -> live `ImpactReportModal` audit metrics (`403` verified under `OBSERVER`).
4. `ALL_SCENARIOS` in `src/scenarios/index.ts` remains unchanged (`mine-crisis`, `flood-response`, `metro-collapse`).
5. `backend\.venv\Scripts\python -m pytest -v`, `npx --no-install tsc --noEmit`, `npm test`, and `npm run build` all pass with exit code `0`, and zero background dev servers remain running.

---

## 4. Out of Scope for Module 4

- Adding flagship Scenario 4 (`dubai-metro-blue`) UI card/assets or RTA/DCD custom scenario copy (`Module 5`).
- `RiskBench` automated agent evaluation harness and production deployment verification (`Module 6`).
