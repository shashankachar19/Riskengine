# Track Specification: Module 6 — CitizenIntel Field-Reporting Agent & Jurisdiction-Aware CorridorClearance (LAC / ITS / SACHET / TETRA) Agent

> **Track ID:** `module_6_citizen_intel_corridor_clearance_20261209`  
> **Track Type:** Feature / Multi-Agent Field Intelligence, PII-Safe Crowd Intake & Post-Approval Civil/Telecom Clearance  
> **Branch:** `dubai-mvp`  
> **Design System Constraint:** Strictly locked to the 5-color Dune production palette (`#442C1B` Bistre, `#E0D0B6` Dun, `#CC9E4C` Satin Sheen Gold, `#6B2717` Seal Brown, `#8B9EA5` Cadet Gray, plus `#F6EFE2` / `#EFE4D0` light Dun tints). **ZERO** green/emerald/teal/cyan hexes or Tailwind classes (`emerald-*`, `green-*`, `teal-*`, `cyan-*`, `#10b981`, `#059669`, `#047857`, `#065f46`, `#34d399`, `#38bdf8`), zero theme switchers, zero emojis.

---

## 1. Overview & Architecture Expansion

With Module 5B complete (`5c591ee`), RiskEngine operates on three consolidated scenarios (`dubai-metro-blue`, `mine-crisis`, `flood-response`), a unified LLM-driven `TacticalPlanDecision` planner, dual-clock telemetry timelines, and live fleet sync. However, two real-world operational loops remain outside the agent graph:

1. **Inbound Crowdsourced & Operator Obstruction Reporting (`CitizenIntel`, Agent #6):** Currently hazards enter only via static sensor breaches or manual map clicks. In real emergencies, live road obstructions originate from citizen/motorist channels (**RTA Madinati / Dubai Police**, **ERSS Dial-112**, or **Pit Dispatch Tablet / Haul-Truck Radio**), often containing sensitive caller PII (Emirates IDs, Aadhaar numbers, Indian/UAE phone numbers, or personal names) that must never leak into logs, WebSockets, database rows, or LLM prompts.
2. **Post-Approval Right-of-Way Clearing (`CorridorClearance`, Agent #7):** After Commander approval at `HITL-409`, `dispatcher_and_audit_node` confirms dispatch without coordinating upstream Telecom Location Area Code (**LAC**) motorist/resident cell broadcasts, urban ITS traffic signal preemption, or mine haul-road halts along the authorized `.graphml` route geometry.

Module 6 closes both loops end-to-end by extending RiskEngine to a **7-agent (`Perception`, `RiskAnalyst`, `CitizenIntel`, `RouteNavigator`, `CorridorClearance`, `FleetDispatcher`, `AuditSafety`), 6-node (`perception -> risk_analyst -> route_navigator -> hitl_gate --[approve]--> corridor_clearance -> dispatcher_and_audit`)** architecture.

*(Implementation note from codebase inspection: FastAPI incident endpoints live in `backend/app/routers/incidents.py`; there is no `backend/app/api/routes.py` module.)*

---

## 2. Functional Requirements

### 2.1 Agent #6 — `CitizenIntel` Road-Blockage & Field-Reporting Agent

1. **Jurisdiction-Authentic Intake Channels (3 Active Sites Only):**
   - `dubai-metro-blue`: **RTA Madinati / Dubai Police Vehicle Obstruction** (`RTA MADINATI`)
   - `flood-response`: **ERSS Dial-112 / District Control** (`ERSS DIAL-112`)
   - `mine-crisis`: **Pit Dispatch Tablet / Haul-Truck Operator** (`PIT RADIO`)

2. **PII Firewall Extensions (`backend/app/security/sanitizer.py`) — Mandatory First Step:**
   - Extend `SENSITIVE_FIELD_KEYS` and `_LABELED_NAME_PATTERN` to redact `reporter`, `reporter_name`, `reporter_contact`, `citizen`, `caller`, and `motorist`.
   - Add regex redaction for:
     - **Indian Aadhaar** 12-digit identifiers (`\b[2-9]\d{3}[\s\-]?\d{4}[\s\-]?\d{4}\b` — guarded so decimal GPS coordinates and ISO timestamps do not trigger false positives) -> `[PII_AADHAAR]`.
     - **Indian 10-digit mobile numbers** (both prefixed `+91...` and bare `6–9XXXXXXXXX`) -> `[PII_PHONE]`.
     - Existing **Emirates ID (`784-...`) -> `[PII_EMIRATES_ID]`**, emails -> `[PII_EMAIL]`, and UAE `05...` phones -> `[PII_PHONE]`.
   - Every incoming `report_text` and `reporter_contact` MUST be sanitized BEFORE reaching `CitizenIntel` tools, `IncidentState`, `RouteNavigator` LLM prompts, WebSocket broadcasts, or database persistence. Increment `pii_redactions_count` by the exact redaction count. Store `reporter_contact_redacted: bool` / redacted summary only — raw `reporter_contact` strings are never persisted or broadcast.

3. **Backend REST Endpoint (`backend/app/routers/incidents.py`):**
   - Add `POST /api/incidents/{incident_id}/citizen-reports` guarded by `Depends(require_commander)` (so `OBSERVER` receives HTTP `403`, cross-tenant callers receive HTTP `403`, unknown `incident_id` returns `404`, and `RESOLVED` / `FAILED` incidents return `409 Conflict`).
   - Request schema `CitizenReportRequest` (`ConfigDict(extra="forbid")` in `backend/app/schemas/incidents.py`):
     - `coord: GeoJsonLngLat` (`[lng, lat]`)
     - `report_text: str` (`min_length=1`)
     - `channel_source: str | None = None` (defaults cleanly to the active site's canonical channel)
     - `reporter_contact: str | None = None`
     - `radius_m: float = Field(default=100.0, gt=0.0, le=5000.0)`
     - `source_mode: Literal["manual", "auto_feed"] = "manual"`

4. **Instrumented `CitizenIntel` Tools (`backend/app/agents/tools.py`):**
   - `ingest_citizen_report` (`run_ingest_citizen_report`): validates `site_id` against `SITE_CONFIGS`, snaps `[lng, lat]` to the cached `.graphml` road network via `_snap_to_main_component`, builds the redacted `CitizenReportRecord`, and logs a measured `TOOL_CALL` (`agent_name="CitizenIntel"`, `tool_name="ingest_citizen_report"`, `latency_ms`).
   - `validate_corridor_impact` (`run_validate_corridor_impact`): measures haversine point-to-polyline distance from `snapped_coord` to the currently active route (`alternate_route` if set, else `primary_route`), invokes `invalidate_edges_near` around `coord` with `radius_m`, determines `corridor_impacted` (`invalidated_edges_count > 0` or distance `<= max(radius_m, 150.0)`), returns impacted road names + edge count, and logs a measured `TOOL_CALL` (`agent_name="CitizenIntel"`, `tool_name="validate_corridor_impact"`, `latency_ms`).
   - Registered in `ALL_AGENT_TOOLS` cleanly.

5. **Graph Integration & WebSocket Emission (`protocol.py`, `service.py`, `graph.py`):**
   - Extend `AgentName` in `backend/app/schemas/protocol.py` and `src/types/protocol.ts` with `"CitizenIntel"` and `"CorridorClearance"`.
   - Add discriminated WebSocket event #12: `CITIZEN_REPORT_INGESTED` (`CitizenReportIngestedEvent`) carrying `report_id`, `site_id`, `channel_source`, `source_mode`, `coord`, `snapped_coord`, `radius_m`, `sanitized_report`, `pii_redactions_count`, `corridor_impacted`, `distance_to_route_m`, `invalidated_edges_count`, `impacted_road_names`, `reported_at`, and updated `operational_timeline`.
   - In `IncidentOrchestrator.submit_citizen_report(...)` (`backend/app/agents/service.py`):
     1. Sanitize `report_text`, `channel_source`, and `reporter_contact` via `sanitizer.py` FIRST.
     2. Run `run_ingest_citizen_report` and `run_validate_corridor_impact` (`CitizenIntel` tool calls logged to DB + broadcast over WS).
     3. Persist sanitized report into `record.citizen_reports` + `incidents.citizen_reports_json` and broadcast `CITIZEN_REPORT_INGESTED`.
     4. If incident status is `OPERATIONAL`, automatically trigger LangGraph up to `HITL-409` with the blocked coordinate (or updated `blocked_points`) so `RouteNavigator` avoids the reported obstruction. If `AWAITING_APPROVAL` or `REPLANNING`, resume the checkpoint via `Command(resume={"decision": "reject_replan", "commander_note": sanitized_directive, "extra_blocked_points": [...]})` when corridor is impacted (or hazard point lies near active corridor), triggering a fresh `RouteNavigator` bypass & `HITL-409` proposal with transparent Dual-Clock timeline entries (`FIELD_OPS` report + `AI_COMPUTE` validation).

6. **Decoupled Frontend Intake & Map Pins (`src/utils/citizenFeedAdapter.ts`, `GISMap.tsx`, `SimContext.tsx`):**
   - Create isolated adapter module `src/utils/citizenFeedAdapter.ts` encapsulating site-specific realistic report templates (3 canonical sites only), interval scheduler (`createCitizenFeedController`), and pure helper functions so Auto-Feed vs Manual intake can be enabled, tested, or removed independently.
   - Add compact Dune-styled **Citizen Intel Controls** inside `GISMap.tsx` anchored cleanly on the left stack below the basemap switcher (`top-[76px] left-2.5` for `CITIZEN INTEL` button; `top-[108px] left-2.5` for `AUTO FEED: OFF | ON` toggle, `w <= 140px`, `max-h` clear of `SlopeDisplacementPanel` below and clear of `guided-status-banner` starting `>= x=166` at `1280x580`; registered in `hudObstacles`):
     - `AUTO FEED` defaults strictly to **`OFF`** on session boot so background feeds never hijack manual workflows unexpectedly.
     - Clicking `CITIZEN INTEL` opens a compact Dune-styled **Field Report Popover** (`#F6EFE2` / `#EFE4D0` card, `#442C1B` text, `#CC9E4C` primary submit CTA) with: site channel indicator (`RTA MADINATI` / `ERSS DIAL-112` / `PIT RADIO`), **"Snap Near Route"** & **"Pick Pin on Map"** coordinate controls, `report_text` input, optional `reporter_contact` field (to demonstrate live PII masking), and **"Submit Field Report"** action.
   - Render verified citizen reports on `GISMap.tsx` as distinct **Seal Brown (`#6B2717`)** citizen-report beacons (`#F6EFE2` glyph / `#CC9E4C` accent halo, zero emojis) with Bistre (`#442C1B`) hover tooltips showing uppercase channel tag, source mode (`MANUAL` / `AUTO FEED`), and sanitized summary.

---

### 2.2 Agent #7 — `CorridorClearance` Automatic Post-Approval Civil & Telecom LAC Agent

1. **Zero-Click Automatic Execution in `StateGraph` (`backend/app/agents/graph.py`):**
   - Insert `corridor_clearance_node` into `build_incident_graph` immediately after Commander `approve` in `hitl_gate_node`:
     - Edge routing: `hitl_gate --("approve")--> corridor_clearance --> dispatcher_and_audit --> END`.
     - Guardrail: `corridor_clearance_node` explicitly verifies `state.get("hitl_decision") == "approve"`, raising `PermissionError` if ever invoked without Commander sign-off.
     - Executes strictly automatically upon approval — requires zero extra user click.

2. **Real Geometry-Grounded Clearance Tools (`backend/app/agents/tools.py`):**
   - `compute_route_lac_sectors` (`run_compute_route_lac_sectors`):
     - Consumes the actual approved `.graphml` route geometry (`route_coords: list[GeoJsonLngLat]`) and partitions cumulative path length into `2–4` contiguous **Telecom LAC** cell sectors (2 sectors for short routes `<= 3.5 km`, 3 sectors up to `8.0 km`, 4 sectors above `8.0 km`) plus mid-sector signal preemption / checkpoint coordinates anchored directly on real polyline vertices.
     - Assigns site-authentic MCC/MNC-style LAC & Cell IDs (Dubai `LAC-4242-01..04`, Teesta `LAC-4041-01..03`, Ballari `LAC-4045-01..03`), calculates per-sector center `[lng, lat]`, radius (`350m–900m`), junction checkpoint `[lng, lat]`, and emits a measured `TOOL_CALL` (`agent_name="CorridorClearance"`, `latency_ms`).
   - `dispatch_corridor_clearance` (`run_dispatch_corridor_clearance`):
     - Constructs jurisdiction-authentic structured clearance broadcasts tailored to the active theater and emits a measured `TOOL_CALL` (`agent_name="CorridorClearance"`, `latency_ms`):
       - **`dubai-metro-blue` (UAE):**
         1. `Telecom LAC Broadcast` — *"Give Way — Emergency Vehicle Priority (UAE Federal Decree-Law No. 14/2024)"* across all computed `LAC-4242-*` sectors.
         2. `RTA ITS Green-Wave` — automated traffic signal preemption across route junction checkpoints.
         3. `RTA VMS Gantries` — overhead highway Dynamic Message Sign advisories clearing shoulder & priority lanes.
         4. `Dubai Police / DCAS FM Alert` — in-vehicle RDS emergency broadcast along the Ras Al Khor / Metro Blue Line corridor.
       - **`flood-response` (Sikkim, India):**
         1. `NDMA SACHET (CAP)` — geo-targeted Telecom `LAC-4041-*` valley alert & evacuation broadcast.
         2. `ERSS Dial-112 / Sikkim Traffic Police` — NH-10 / Teesta bypass priority convoy hold & single-lane escort.
         3. `DDMA Valley PA / Sirens` — Chungthang sector civil warning beacons & spillway clearance.
       - **`mine-crisis` (Ballari, India):**
         1. `Mine VHF/TETRA Priority` — internal haul-truck stop order & ramp right-of-way.
         2. `DGMS Mine Control & Sirens` — statutory bench evacuation & Emergency Control Room lock.
         3. `Ballari Police / Telecom LAC` — external cell-sector motorist advisory (`LAC-4045-*`) along the Sandur approach road.

3. **Protocol, Persistence & Dual-Clock Timeline (`protocol.py`, `incidents.py`, `models.py`, `repository.py`, `0003`):**
   - Add discriminated WebSocket event #13: `CORRIDOR_CLEARANCE_DISPATCHED` (`CorridorClearanceDispatchedEvent`) carrying `site_id`, `authority`, `responder_unit`, `route_id`, `lac_sectors`, `clearance_channels`, `signal_preemptions_count`, `summary`, `dispatched_at`, and updated `operational_timeline`.
   - Persist `citizen_reports_json` and `corridor_clearance_json` on `Incident` (`backend/app/db/models.py`) via **Alembic migration `0003_citizen_reports_and_clearance.py`** (`down_revision = "0002_fleet_and_timeline_json"`) using `op.batch_alter_table("incidents")` so upgrades/downgrades run cleanly on both SQLite and PostgreSQL.
   - Return `citizen_reports: list[CitizenReportRecord]` and `corridor_clearance: CorridorClearanceRecord | None` in both `IncidentStateResponse` and `AuditReportResponse`.
   - Append transparent Dual-Clock timeline entries in `build_operational_timeline`:
     - When citizen reports exist: `FIELD_OPS` ("Citizen/Field Obstruction Reported") + `AI_COMPUTE` ("CitizenIntel Corridor Validation").
     - When clearance dispatches: `AI_COMPUTE` ("AI LAC Sector & Signal Preemption Computation") + `FIELD_OPS` ("Corridor Clearance & LAC Broadcast Propagated across N sectors").

4. **Live Map Overlays, Logs & Audit Export (`GISMap.tsx`, `CommandLog.tsx`, `ImpactReportModal.tsx`):**
   - **Map Visualization (`GISMap.tsx`, Strictly Dune Palette):**
     - Render computed **LAC Telecom Cell-Sector rings** with `L.circle` using **Cadet Gray (`#8B9EA5`)** dashed outlines (`dashArray: '6, 6'`, subtle translucent Cadet Gray fill) and crisp **Bistre (`#442C1B`)** badges (`LAC-XXXX`) with Dun/Cream `#F6EFE2` typography.
     - Render sequential **Signal Preemption / Clearance Checkpoints** along the authorized route with **Satin Sheen Gold (`#CC9E4C`)** animated concentric pulse markers and Bistre centers — strictly **ZERO** green, emerald, teal, or cyan colors!
   - **Logs & Timeline (`CommandLog.tsx`):**
     - Render dedicated structured **`CITIZEN INTEL`** card (Seal Brown `#6B2717` border/tag, uppercase channel chip, `PII SAFE` indicator if redactions `> 0`, route distance + edge count) and **`CORRIDOR CLEARANCE`** card (Satin Sheen Gold `#CC9E4C` accent + Bistre header, displaying LAC count, signal preemptions count, and dispatched civil/telecom channels).
   - **Audit Report Modal & Printed Dune PDF (`ImpactReportModal.tsx`):**
     - Add a **Citizen Intel & Corridor Clearance Broadcasts** section inside both the modal UI and `buildAuditReportPrintHtml()` printable HTML/PDF export, keeping regulatory badges (`RTA / DCD`, `NDMA / SACHET`, `DGMS`) and the 5-color Dune print palette intact.

---

## 3. Verification & Acceptance Criteria

1. **Backend (`pytest`):**
   - PII firewall tests proving Aadhaar (`[PII_AADHAAR]`), Indian mobile & UAE `05...` phones (`[PII_PHONE]`), Emirates ID (`[PII_EMIRATES_ID]`), and labeled caller names are masked cleanly before storage/broadcast and never collide with `[lng, lat]` coordinates.
   - `POST /api/incidents/{id}/citizen-reports` RBAC test confirming `OBSERVER` JWT returns `403`, cross-tenant returns `403`, and `COMMANDER` triggers `CitizenIntel` edge invalidation -> `RouteNavigator` bypass -> `HITL-409` while emitting `CITIZEN_REPORT_INGESTED`.
   - Post-approval graph test proving Commander `APPROVE` automatically invokes `corridor_clearance_node` -> `compute_route_lac_sectors` & `dispatch_corridor_clearance` across all 3 scenarios (`Dubai RTA ITS/LAC/VMS/DCAS`, `Teesta NDMA SACHET/LAC/Dial-112`, `Mine VHF/TETRA/DGMS/Ballari LAC`) and emits `CORRIDOR_CLEARANCE_DISPATCHED`.
   - Alembic migration `0003` upgrade/downgrade test passes cleanly on SQLite.
2. **Frontend Static & Unit Tests:**
   - Vitest tests for `citizenFeedAdapter`, `riskEngineApi` (`submitCitizenReport` + parsing events #12 & #13), `SimContext` hydration, and `buildAuditReportPrintHtml()` Citizens & Clearance PDF tables.
   - `npx --no-install tsc --noEmit`, `npm test -- --run`, and `npm run build` all exit `0`.
   - Source color audit grep across `src/` returns **0** matches for `emerald-`, `green-`, `teal-`, `cyan-`, `#10b981`, `#059669`, `#047857`, `#065f46`, `#34d399`, `#38bdf8`.
3. **Playwright MCP Visual & Functional E2E Audit (`1280x580`):**
   - Against temporary local FastAPI (`LLM_PROVIDER=mock`, temp SQLite DB) + Vite dev server across `dubai-metro-blue` and `flood-response`:
     - `OBSERVER` role shows `403` denial when attempting citizen report injection.
     - Manual `CITIZEN INTEL` submission with embedded PII triggers `PII MASKED`, Seal Brown citizen pin, corridor invalidation, and `HITL-409` bypass replan.
     - `AUTO FEED: OFF | ON` toggle operates independently without overlap.
     - Commander approval automatically triggers `CorridorClearance`, rendering Cadet Gray `LAC-*` rings + Satin Sheen Gold preemption pulses on the map, `CITIZEN INTEL` & `CORRIDOR CLEARANCE` cards in `LOGS`/`TIMELINE`, and Citizen & Clearance tables in `ImpactReportModal` + Print PDF HTML.
     - Zero HUD overlaps at `1280x580`, zero green/cyan remnants, zero console errors, temporary servers and DB artifacts cleaned up afterward.
