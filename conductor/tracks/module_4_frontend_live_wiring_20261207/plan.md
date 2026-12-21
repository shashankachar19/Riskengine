# Implementation Plan: Module 4 — Live Frontend-Backend WebSocket Bridge, Click-to-Block GIS Rerouting, Tool-Call Logs & Real HITL/Audit UI

> **Track ID:** `module_4_frontend_live_wiring_20261207`  
> **Branch:** `dubai-mvp`  
> **Specification:** [spec.md](./spec.md)  
> **Workflow:** [../../workflow.md](../../workflow.md)

---

## Phase 1: Geo Utilities, Typed Backend API/WS Client & Unit Tests (TDD)

- [x] Task: Configure Vitest (`vitest` devDependency + `npm test` script) and update shared TypeScript protocol contracts (`f113213`)
  - [x] Install `vitest` in `package.json` (`devDependencies`) and add `"test": "vitest run"` script cleanly
  - [x] Add `RoutePayloadResponse` and `IncidentStateResponse` interfaces to `src/types/protocol.ts` matching `backend/app/schemas/incidents.py` strictly

- [x] Task: Build and test GeoJSON <-> Leaflet coordinate converters (`Red` -> `Green`) (`3489f13`)
  - [x] Write failing tests in `src/utils/geo.test.ts` proving `[lng, lat] -> [lat, lng]`, `[lat, lng] -> [lng, lat]`, polyline conversion, finite bounds checking, and interior midpoint computation (`Red`)
  - [x] Implement pure converters in `src/utils/geo.ts` (`Green`) and confirm `npm test` passes

- [x] Task: Build and test typed REST + WebSocket backend adapter (`Red` -> `Green`) (`2c8321e`)
  - [x] Write failing unit tests in `src/services/riskEngineApi.test.ts` mocking `fetch` and `WebSocket` cleanly to verify all REST calls, JWT `Authorization: Bearer` headers, `RiskEngineApiError` `401/403/409` parsing, and `?token=<jwt>` WebSocket lifecycle cleanup (`Red`)
  - [x] Implement `src/services/riskEngineApi.ts` (`checkHealth`, `fetchDemoToken`, `createIncident`, `triggerIncident`, `injectBlockage`, `submitHitlDecision`, `fetchAuditReport`, `connectIncidentSocket`) (`Green`) and confirm `npm test` & `npx --no-install tsc --noEmit` pass

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: `2c8321e`]

---

## Phase 2: Dual-Mode `SimContext` Refactor & Live Interactive `GISMap`

- [x] Task: Extend scenario & log types (`src/scenarios/types.ts`) safely preserving offline scenarios (`e015992`)
  - [x] Add optional live metadata fields (`toolCall`, `agentName`, `latencyMs`, `piiRedacted`) to `LogEntry` and live session fields without altering any `src/scenarios/*Scenario.ts` files or adding `dubai-metro-blue` to `ALL_SCENARIOS`

- [x] Task: Refactor `src/store/SimContext.tsx` into a dual-mode Live Agent + Offline Fallback bridge (`d5655e6`)
  - [x] Implement `?demo=offline` + `/api/health` auto-fallback detection with abort/epoch guards safe under React 19 `StrictMode`
  - [x] Wire JWT `fetchDemoToken` (`COMMANDER` default + `switchRole('COMMANDER' | 'OBSERVER')`), `createIncident`, `triggerIncident`, `injectLiveBlockage`, `submitLiveHitlDecision`, live WS frame dispatch reducer, and `fetchAuditReport` on `INCIDENT_RESOLVED`
  - [x] Surface `403` / `FORBIDDEN_ROLE` errors as clear RBAC toast/banner state without locking UI controls

- [x] Task: Upgrade `src/components/GISMap.tsx` for live solver polylines, aerial mode, and click-to-block hazards (`d5655e6`)
  - [x] Preserve collapsed/expanded `SlopeDisplacementPanel` (`SHRINK`/`EXPAND`), dark OSM filter styling, and SVG beacons
  - [x] Render backend `livePrimaryRoute` and `liveAlternateRoute` (switching cleanly between `ground` emerald bypass and `aerial` sky corridor + helicopter vector)
  - [x] Add floating `INJECT LIVE HAZARD` crosshair mode toggle registering imperative `L.map.on('click', ...)` with exact `map.off('click', ...)` cleanup and shockwave pin rendering
  - [x] Ensure `HoverBottomNav.tsx` Step 3 preset cascading failure CTA works seamlessly in Live Mode via `injectLiveBlockage` on `polylineMidpoint(livePrimaryRoute)` (and passes `500m` radius on `flood-response` to trigger real aerial pivot)

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: `d5655e6`]

---

## Phase 3: Tool-Call Logs, HITL-409 Modal, Header Role Pills, Live Audit PDF & E2E Verification

- [x] Task: Upgrade `CommandLog.tsx`, `ApprovalModal.tsx`, `Header.tsx`, and `ImpactReportModal.tsx` (`8960529`)
  - [x] Update `src/components/CommandLog.tsx` to render structured `TOOL_CALL` cards (`tool_name`, `latency_ms`, `args_summary`, `result_summary`) and PII firewall redaction badges alongside streamed `AGENT_THOUGHT` rows
  - [x] Update `src/components/ApprovalModal.tsx` to render live `HITL-409` distance/ETA deltas, `replan_count`, tactical directive textarea (`commanderNote`), `[ REJECT & REPLAN ]` button, `[ AUTHORIZE DYNAMIC REPLAN ]` button, and `OBSERVER` RBAC notice
  - [x] Update `src/components/Header.tsx` with `LIVE AGENT` / `OFFLINE SIM` pill, `COMMANDER` / `OBSERVER` switcher, and RBAC toast banner in `CommandCenter.tsx`
  - [x] Update `src/components/ImpactReportModal.tsx` and `handleDownloadPDF()` to display real DB-backed `audit_id`, `response_time_s`, `replan_latency_s`, `tool_calls_count`, `pii_redactions_count`, and chronological tool traces / HITL decisions when in Live Mode

- [x] Task: Run automated unit checks, cross-stack build gates, and live UI-to-Backend E2E check (`8960529`)
  - [x] Execute temporary local FastAPI (`LLM_PROVIDER=mock`) + Vite end-to-end Playwright verification confirming live connection, streamed `TOOL_CALL` rendering, `INJECT LIVE HAZARD` map click, `reject_replan` -> `approve`, live `ImpactReportModal` metrics, and `OBSERVER` `403` toast, then cleanly shut down both servers
  - [x] Confirm `src/scenarios/index.ts` does NOT include `dubai-metro-blue` yet (`3` scenarios only)
  - [x] Run `backend\.venv\Scripts\python -m pytest -v`, `npm test`, `npx --no-install tsc --noEmit`, and `npm run build` cleanly with zero background dev servers running

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: `8960529`]
