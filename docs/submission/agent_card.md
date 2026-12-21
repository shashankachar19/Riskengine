# RiskEngine — Official 13-Prompt Agent Card

> **Platform:** RiskEngine (`dubai-mvp`)  
> **Competition:** Dubai Chamber of Digital Economy — *Create AI Agents Championship*  
> **Evaluation Proof:** `RiskBench` **24 / 24 (100.0%)** in `1,829.3 ms` ([riskbench_report.md](../riskbench_report.md))

---

### 1. Task (What job does the agent perform?)
RiskEngine coordinates autonomous multi-agent emergency triage, dynamic bypass routing, field-report anti-spoofing verification, fleet reallocation, and jurisdiction-aware corridor clearance when primary disasters and cascading secondary road blockages threaten safety-critical infrastructure (`dubai-metro-blue`, `mine-crisis`, `flood-response`).

### 2. Trigger (What initiates execution?)
- **Automated Telemetry Breach:** `POST /api/incidents/{id}/telemetry` or `POST /api/incidents/{id}/trigger` when sensor readings cross site thresholds (`PIEZO-DUBAI-07 >= 12.0 bar`, `GEO-SENSOR-402 >= 10.0 mm`, `RADAR-GAUGE-09 >= 3,500 m³/s`).
- **Operator Click-to-Block Hazard:** `POST /api/incidents/{id}/inject-blockage` from 2D Leaflet map or 3D Mine Digital Twin raycast.
- **Field / Citizen Report Intake:** `POST /api/incidents/{id}/citizen-report` (`RTA MADINATI`, `DUBAI POLICE EYE`, `ERSS DIAL-112`, `PIT RADIO`).

### 3. Workflow (Step-by-step execution flow)
1. **Perception (`perception` node):** Sanitizes incoming sensor telemetry and classifies severity (`elevated` / `critical` / `extreme`).
2. **Risk Analysis (`risk_analyst` node):** Quantifies anonymized exposed crew in hazard sector `S4` (`14/52` Dubai, `17/42` Mine, `24/58` Teesta).
3. **CitizenIntel Intake (Async REST / Pre-Route):** Scrubs PII, scores report credibility (`0.05–0.99`), drops `< 0.75` noise (`UNVERIFIED_NOISE`), and invalidates impacted corridor edges only when verified (`>= 0.75`) and intersecting the active route.
4. **Route & Fleet Planning (`route_navigator` node):** Invalidates blocked `.graphml` edges, runs weighted A* (or `aerial_fallback` / `staging_extraction` contingency), and binds `TacticalPlanDecision` constraints.
5. **Protocol HITL-409 Gate (`hitl_gate` node):** Suspends LangGraph via native `interrupt()`. If `COMMANDER` clicks **Reject & Replan**, parses natural-language constraints and loops back to `route_navigator` (up to `MAX_REPLAN_CYCLES = 5`).
6. **Corridor Clearance (`corridor_clearance` node):** Unlocks *strictly post-approval*; partitions the approved route into Telecom LAC sectors and dispatches jurisdiction-specific preemption/alerts.
7. **Dispatch & Dual-Clock Audit (`dispatcher_and_audit` node):** Confirms active fleet manifest, separates server-measured `AI_COMPUTE` ms from `FIELD_OPS` milestones, and emits the compliance audit record (`AUD-*`).

### 4. Tools (Deterministic & Agent-Callable Capabilities)
- `query_exposed_personnel` (anonymized sector crew lookup)
- `query_available_fleet` & `update_fleet_manifest` (site fleet readiness, exclusions, valid additions)
- `invalidate_edges_near` & `compute_route` (NetworkX weighted A* solver, road-name avoidance, multimodal disconnect fallback)
- `ingest_citizen_report` & `validate_corridor_impact` (graph snapping, confidence scoring, corridor distance check)
- `compute_route_lac_sectors` & `dispatch_corridor_clearance` (LAC partitioning + RTA EC3 / NDMA SACHET / DGMS VHF-TETRA dispatch)

### 5. Data Sources
- **Geospatial Road & Haul Graphs:** Offline `.graphml` topologies (`dubai-metro-blue.graphml`: `3,644` nodes / `7,463` edges; `flood-response.graphml`: `42` nodes / `86` edges; engineered spiral `mine-crisis.graphml`: `152` nodes / `312` edges with `elev_m`).
- **3D Digital Twin Assets:** `public/models/manifest.json` (5 CC0 `.glb` vehicles/equipment + `public/draco/` decoder) synchronized with `MINE_CARVED_CORRIDORS`.
- **Operational Profiles & Persistence:** Site telemetry baselines, fleet manifests, and PostgreSQL/SQLite tables (`tenants`, `incidents`, `telemetry_events`, `agent_tool_traces`, `hitl_decisions` via Alembic `0003`).

### 6. Agent Shape (7 Agents / 6 LangGraph Nodes)
Seven specialized agent roles (**`Perception`**, **`RiskAnalyst`**, **`CitizenIntel`**, **`RouteNavigator`**, **`CorridorClearance`**, **`FleetDispatcher`**, **`AuditSafety`**) operating over a **6-node LangGraph `StateGraph`** (`perception`, `risk_analyst`, `route_navigator`, `hitl_gate`, `corridor_clearance`, `dispatcher_and_audit`) plus REST/WebSocket `CitizenIntel` intake.

### 7. Human-in-the-Loop (HITL-409) Approval Points
- **Mandatory Gate (`hitl_gate`):** No bypass route, fleet swap, or `CorridorClearance` broadcast can execute without explicit `COMMANDER` JWT-authenticated approval (`POST /api/incidents/{id}/hitl` or WebSocket `HITL_DECISION`).
- **Reject & Replan Loop:** Commanders can reject with plain-English instructions (e.g., `"DCD-2 is stuck; avoid E44"` or `"Helicopters grounded, use staging boat"`), triggering deterministic + LLM constraint extraction and live route recomputation.

### 8. Failure Handling & Guardrails
- **Generic-Phrase Fake-Unit Guard:** `is_generic_resource_phrase()` + Pydantic validator prevent vague prompts (`"deploy some other available resources"`) from fabricating bogus units.
- **Anti-Spoofing Confidence Gate:** Citizen reports scoring `< 0.75` are flagged `UNVERIFIED_NOISE` with `0` edges invalidated.
- **LLM Resilience:** `llm_max_tokens=384`, 1-shot JSON repair retry, timeout guards, and deterministic fallback ensure routing and HITL-409 never stall if an LLM provider is degraded.
- **Multimodal Disconnect Recovery:** Automatically pivots to `aerial_fallback` (`AIR-1`) or `staging_extraction` (`SDRF-STG` / `NDRF-BOAT`) when surface graph connectivity breaks.

### 9. PII Data Handling & Security
- **Zero-Leakage PII Firewall (`sanitizer.py`):** Deterministically scrubs Emirates IDs (`784-...`), Aadhaar numbers, phone numbers, emails, badge IDs, labeled person names, API tokens, and prompt-injection payloads *before* LLM prompts or persisted logs, while preserving GPS coordinates and ISO-8601 timestamps (`4/4` `RiskBench` PII tests passing).
- **RBAC & Multi-Tenancy:** JWT `COMMANDER` vs. read-only `OBSERVER` (`403` on all mutations/HITL) and strict `tenant_id` isolation across REST and WebSocket endpoints.

### 10. Cost per Task (Measured Compute vs. Estimated Hosting)
- **Measured Offline Benchmark (`RiskBench`, `mock`):** `1,829.3 ms` total across 24 cases (`76.21 ms` avg/case); LLM completion cap `llm_max_tokens=384`; estimated `~1,450` prompt + `~320` completion tokens (`1,770` total tokens) per full incident lifecycle.
- **Local Sovereign VPC (`Ollama qwen2.5:7b-instruct`):** `$0.00000` external token spend; **`~$0.00180` est./incident** amortized GPU/host compute (`~4.7s` tuned replan latency vs. prior `60.45s` baseline).
- **Cloud API + Cloud Run (`gpt-4o-mini` class):** **`~$0.00106` est./incident** (`~$0.00041` est. LLM tokens + `~$0.00065` est. Cloud Run compute).

### 11. Built vs. Planned
- **Built & Verified:** FastAPI + WebSocket backend, 6-node / 7-agent LangGraph `StateGraph` with `HITL-409`, Postgres/Alembic `0003` + `AsyncPostgresSaver`, NetworkX A* routing on 3 `.graphml` theaters, `CitizenIntel` (`>= 0.75` gate), `CorridorClearance` (`RTA_EC3_ITS` / `NDMA_SACHET_LAC` / `MINE_VHF_TETRA`), lazy 3D Three.js Mine Twin (`Mine3DTwin` + 5 CC0 `.glb` assets + carved spiral haul ledges/berms), JWT RBAC + PII firewall, `RiskBench` (`24/24` pass), Cloud Run `Dockerfile` + Vercel config.
- **Planned:** Live OPC-UA/MQTT sensor adapters, live RTA SCATS / Dubai Police Eye webhook connectors, Arabic/English UI localization, and field pilot telemetry binding.

### 12. Limitations & Disclosures
- **Simulated Telemetry & Agency Broadcasts:** Sensor streams, vehicle telemetry, citizen feeds, and outbound `RTA EC3` / `NDMA SACHET` / `DGMS VHF-TETRA` broadcasts are simulated digital-twin integrations (explicitly disclosed in the UI and audit PDFs).
- **Single-Incident Scope & Offline Graphs:** `.graphml` topologies are cached snapshots requiring periodic sync for permanent roadworks; live multi-incident regional fleet optimization (MILP across simultaneous disasters) is planned post-MVP.

### 13. Links
- **Source Repository:** `https://github.com/shashankachar19/Riskengine` (branch `dubai-mvp`)
- **Evaluation Report:** [docs/riskbench_report.md](../riskbench_report.md) & [docs/riskbench_results.json](../riskbench_results.json)
- **Live Judge Demo URLs:** `[DEPLOY_VERCEL_FRONTEND_URL]` · `[DEPLOY_CLOUD_RUN_API_URL]`
