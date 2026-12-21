# Implementation Plan: Module 6 — CitizenIntel Field-Reporting Agent & Jurisdiction-Aware CorridorClearance (LAC / ITS / SACHET / TETRA) Agent

> **Track ID:** `module_6_citizen_intel_corridor_clearance_20261209`  
> **Branch:** `dubai-mvp`  
> **Specification:** [spec.md](./spec.md)  
> **Workflow:** [../../workflow.md](../../workflow.md)

---

## Phase 1: PII Firewall Extensions, Schema Contracts & Alembic 0003 Persistence (TDD)

- [x] Task: Extend PII Firewall for Citizen/Operator Field Reports (`backend/app/security/sanitizer.py`) [4935303]
  - [x] Write failing unit tests in `backend/tests/test_security_and_persistence.py` covering Indian Aadhaar (`12-digit` with/without spaces or hyphens -> `[PII_AADHAAR]`), Indian mobile numbers (`+91` and bare `6-9XXXXXXXXX` -> `[PII_PHONE]`), Emirates ID (`784-...`), reporter/caller name labels, and verifying valid GeoJSON GPS `[lng, lat]` coordinates & ISO timestamps are NOT corrupted (`Red`)
  - [x] Implement Aadhaar, Indian mobile, and caller/reporter label rules cleanly inside `backend/app/security/sanitizer.py` (`Green`)

- [x] Task: Add Shared Protocol Events #12 & #13 and REST/DB Schemas (`protocol.py`, `incidents.py`, `src/types/protocol.ts`) [4935303]
  - [x] Write failing schema & union round-trip tests in `backend/tests/test_protocol.py` and `src/services/riskEngineApi.test.ts` validating `AgentName` additions (`"CitizenIntel"`, `"CorridorClearance"`), `CitizenReportRecord`, `CitizenReportIngestedEvent` (`type="CITIZEN_REPORT_INGESTED"`), `LacSectorSpec`, `ClearanceChannelDispatch`, `CorridorClearanceRecord`, `CorridorClearanceDispatchedEvent` (`type="CORRIDOR_CLEARANCE_DISPATCHED"`), and `CitizenReportRequest` (`Red`)
  - [x] Implement Pydantic v2 schemas in `backend/app/schemas/protocol.py` and `backend/app/schemas/incidents.py`, plus matching TypeScript definitions and type guards in `src/types/protocol.ts` (`Green`)

- [x] Task: Add Alembic `0003_citizen_reports_and_clearance` Migration & ORM/Repository Wiring (`models.py`, `repository.py`) [4935303]
  - [x] Write failing persistence & migration tests in `backend/tests/test_security_and_persistence.py` running `alembic upgrade head` -> `downgrade -1` -> `upgrade head` on SQLite and verifying `citizen_reports_json` and `corridor_clearance_json` round-trip inside `IncidentRepository.get_audit_bundle` (`Red`)
  - [x] Add `citizen_reports_json` and `corridor_clearance_json` mapped columns on `Incident` (`backend/app/db/models.py`), update `IncidentRepository` (`create_incident`, `update_incident_progress`, `update_incident_resolution`, `get_audit_bundle`), and author `backend/alembic/versions/0003_citizen_reports_and_clearance.py` (`down_revision = "0002_fleet_and_timeline_json"`) (`Green`)

- [x] Task: Phase 1 Verification & Checkpoint [checkpoint: 4935303] (Refer to `../../workflow.md` — 86 pytest, 0 tsc, 22 Vitest zero failures)

---

## Phase 2: `CitizenIntel` & `CorridorClearance` Agents, LangGraph 6-Node Flow & API Route (TDD)

- [x] Task: Implement Instrumented `CitizenIntel` & `CorridorClearance` Geospatial Tools (`backend/app/agents/tools.py`) [38feef9]
  - [x] Write failing tool unit tests in `backend/tests/test_agents.py` asserting:
    - `run_ingest_citizen_report` snaps coordinates onto real `.graphml` road graphs and enforces canonical jurisdiction channels (`RTA MADINATI`, `ERSS DIAL-112`, `PIT RADIO`)
    - `run_validate_corridor_impact` calculates distance to active route polyline, calls `invalidate_edges_near`, and logs `TOOL_CALL` traces
    - `run_compute_route_lac_sectors` partitions real solved routes into `2-4` regional LAC cell sectors + junction checkpoints anchored on route coordinates
    - `run_dispatch_corridor_clearance` produces distinct verified channels for Dubai (`Telecom LAC`, `RTA ITS`, `RTA VMS`, `Dubai Police / DCAS`), Teesta (`NDMA SACHET (CAP)`, `Telecom LAC`, `ERSS Dial-112`, `DDMA`), and Mine (`Mine VHF/TETRA`, `DGMS`, `Ballari Police / Telecom LAC`)
    - `build_operational_timeline` appends CitizenIntel and CorridorClearance `AI_COMPUTE` / `FIELD_OPS` entries (`Red`)
  - [x] Implement channel registry, `run_ingest_citizen_report`, `run_validate_corridor_impact`, `run_compute_route_lac_sectors`, `run_dispatch_corridor_clearance`, `@tool` wrappers in `ALL_AGENT_TOOLS`, and timeline builders inside `backend/app/agents/tools.py` (`Green`)

- [x] Task: Wire `corridor_clearance_node` & Citizen State into `StateGraph`, `IncidentOrchestrator`, and `/citizen-reports` Router [38feef9]
  - [x] Write failing graph + HTTP API tests in `backend/tests/test_agents.py` and `backend/tests/test_security_and_persistence.py` proving:
    - `POST /api/incidents/{id}/citizen-reports` returns `403` for `OBSERVER` and cross-tenant tokens
    - `COMMANDER` citizen submission redacts Emirates ID + Aadhaar + phone PII before DB/WS, invalidates road edges, triggers `RouteNavigator` bypass + `HITL-409`, and emits `CITIZEN_REPORT_INGESTED`
    - Commander `APPROVE` automatically invokes `corridor_clearance_node` -> `dispatcher_and_audit_node` -> `INCIDENT_RESOLVED`, emitting `CORRIDOR_CLEARANCE_DISPATCHED` without any extra endpoint call and blocking pre-approval access (`Red`)
  - [x] Add `corridor_clearance_node` to `backend/app/agents/graph.py` (`hitl_gate --approve--> corridor_clearance --> dispatcher_and_audit`), track `citizen_reports` & `corridor_clearance` in `IncidentState`, wire `submit_citizen_report` in `backend/app/agents/service.py`, and add `POST /api/incidents/{incident_id}/citizen-reports` in `backend/app/routers/incidents.py` (`Green`)

- [x] Task: Phase 2 Verification & Checkpoint [checkpoint: 38feef9] (Refer to `../../workflow.md` — full backend `pytest -v` 90/90 green)

---

## Phase 3: Decoupled Citizen Intake UI, LAC/Preemption Map Layers, Command Logs & Dune Audit PDF (TDD)

- [x] Task: Build Decoupled Auto-Feed Adapter, API Client & Live Store Wiring (`citizenFeedAdapter.ts`, `riskEngineApi.ts`, `SimContext.tsx`) [221b669]
  - [x] Write failing Vitest tests in `src/services/riskEngineApi.test.ts` and `src/utils/citizenFeedAdapter.test.ts` validating `submitCitizenReport` fetch contract, `CITIZEN_REPORT_INGESTED` / `CORRIDOR_CLEARANCE_DISPATCHED` schema handling, and isolated `citizenFeedAdapter` site feeds defaulting `AUTO FEED` to `OFF` (`Red`)
  - [x] Create `src/utils/citizenFeedAdapter.ts`, add `submitCitizenReport` to `src/services/riskEngineApi.ts`, and wire `citizenReports`, `corridorClearance`, `autoFeedEnabled`, `submitLiveCitizenReport`, and click-to-pick citizen coordinate mode inside `src/store/SimContext.tsx` (`Green`)

- [x] Task: Render `CITIZEN INTEL` Drawer/Auto-Feed Toggle, Citizen Pins, LAC Rings & Preemption Pulses (`GISMap.tsx`) [221b669]
  - [x] Verify HUD clearance at `1280x580`: anchor `CITIZEN INTEL` pill (`top-[76px] left-2.5`) and `AUTO FEED: OFF | ON` toggle (`top-[108px] left-2.5`, `max-w-[140px]`) clear of `guided-status-banner` (`>= x=166`) and `SlopeDisplacementPanel` below, and register in `hudObstacles`
  - [x] Build compact Dune-styled Field Report Popover supporting `Snap Near Route`, `Pick Pin on Map`, report text, optional contact PII input, and channel indicator
  - [x] Render **Seal Brown (`#6B2717`)** citizen report markers with Bistre channel tooltips, **Cadet Gray (`#8B9EA5`)** dashed `LAC-*` rings, and **Satin Sheen Gold (`#CC9E4C`)** signal-preemption pulses along the approved corridor (strictly zero green/emerald/teal/cyan colors)

- [x] Task: Add `CITIZEN INTEL` / `CORRIDOR CLEARANCE` Cards (`CommandLog.tsx`) & Audit Table (`ImpactReportModal.tsx`) [221b669]
  - [x] Write/extend failing Vitest tests in `src/components/ImpactReportModal.test.ts` checking Citizen Reports + Corridor Clearance Broadcasts tables in `buildAuditReportPrintHtml()` alongside strict zero-green and zero-emoji assertions (`Red`)
  - [x] Add structured `CITIZEN INTEL` and `CORRIDOR CLEARANCE` cards in `src/components/CommandLog.tsx` (`LOGS` & `TIMELINE` tabs) and render the **Citizen Intel & Corridor Clearance Broadcasts** section inside `src/components/ImpactReportModal.tsx` modal & print HTML (`Green`)

- [x] Task: Full-Stack Verification Gates & Playwright `1280x580` Visual/E2E Audit [221b669]
  - [x] Run forbidden-color source grep across `src/` confirming `0` matches for `emerald-`, `green-`, `teal-`, `cyan-`, `#10b981`, `#059669`, `#047857`, `#065f46`, `#34d399`, `#38bdf8`
  - [x] Start temporary isolated FastAPI (`LLM_PROVIDER=mock`, temp SQLite DB) + Vite dev server and verify via Playwright MCP at `1280x580` across `dubai-metro-blue` and `flood-response`:
    - `OBSERVER` blocked with HTTP `403` on citizen report submission
    - Manual `CITIZEN INTEL` report with embedded PII (`784-...` / Aadhaar / phone) masks PII cleanly, drops Seal Brown pin, invalidates corridor, and triggers `RouteNavigator` bypass + `HITL-409`
    - Off-corridor pin renders `MONITORED (NO CORRIDOR IMPACT)` with zero HITL halt
    - `AUTO FEED: OFF | ON` toggle activates & stops cleanly with zero overlap (`overlaps: []` both open and closed)
    - Commander approval automatically runs `CorridorClearance`, rendering Cadet Gray `LAC-*` rings, Satin Sheen Gold preemption pulses, `CommandLog` cards, Dual-Clock timeline entries, and Audit modal/PDF Citizen & Clearance tables with zero console errors
  - [x] Shut down temporary servers cleanly, delete temp DB and `.playwright-mcp/` artifacts, and preserve untracked local files untouched
  - [x] Run final exit-0 gates: `.\backend\.venv\Scripts\python.exe -m pytest backend\tests -v` (90/90 passed), `npm test -- --run` (27/27 passed), `npx --no-install tsc --noEmit` (0 errors), `npm run build` (0 errors)

- [x] Task: Phase 3 Verification & Track Sign-Off [checkpoint: 221b669] (Refer to `../../workflow.md`; local commits only on `dubai-mvp`, zero `git push`)
