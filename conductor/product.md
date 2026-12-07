# Product Definition: RiskEngine (Dubai Championship Edition)

> **Project Name:** RiskEngine  
> **Target Competition:** Dubai Chamber of Digital Economy — *Create AI Agents Championship*  
> **Competition Category:** Best Business AI Agent  
> **Target MVP Deadline:** Late December 2026 / January 2027  
> **Active Development Branch:** `dubai-mvp`

---

## 1. Executive Vision

**RiskEngine** is an Autonomous Multi-Agent Crisis Command Layer and live operational digital twin designed for safety-critical industrial, hydrological, and urban infrastructure environments.

When primary crises strike—and cascading secondary failures sever evacuation corridors—legacy alerting dashboards overload human operators with raw sensor alarms. RiskEngine closes the **Sense → Understand → Decide → Coordinate → Adapt → Audit** loop autonomously by coupling real geospatial graph routing, five tool-calling AI agents, PII-safe telemetry ingestion, and mandatory server-side **Human-in-the-Loop (HITL-409)** authorization.

### Baseline Context (Brownfield Starting Point)
- **Prior State (GATEWAYS 2026 1st-Place Prototype):** A 100% client-side React 19 / TypeScript / Vite / Leaflet single-page application running scripted scenarios with pre-plotted route arrays, `setTimeout`-simulated agent thinking phases, and static benchmark metrics.
- **Championship Transformation:** Upgrade the deterministic simulation into a genuine multi-agent, database-backed crisis orchestration engine where routes are solved dynamically on real road topology graphs, human safety commanders can inject arbitrary unscripted hazards directly on the map, approve or **reject-and-replan** AI decisions via persisted checkpoints, and inspect genuinely measured coordination timings.

---

## 2. Target Users & Roles

1. **Incident Commander (`COMMANDER` Role — JWT Protected)**
   - Senior control-room safety officer responsible for overseeing active operations, injecting/validating hazard alerts, inspecting AI-computed extraction vectors, and granting or rejecting **Protocol HITL-409** route overrides.
2. **Audit / Executive Observer (`OBSERVER` Role — JWT Protected)**
   - Site engineers, municipal inspectors, regulators (e.g., RTA, Dubai Civil Defence, DGMS, NDMA, BMRCL), and championship evaluators reviewing live telemetry logs, map state, and compliance audit PDFs with read-only permissions.

---

## 3. Core Product Differentiators

1. **Live Dynamic Road-Graph Rerouting (Click-to-Block Hazards):**
   - Replaces static pre-plotted `[lat, lng]` coordinate arrays with offline OpenStreetMap topological road graphs (`.graphml`) loaded via **OSMnx** and solved at runtime via **NetworkX** weighted A* / Dijkstra.
   - Operators can click anywhere on the active road network to inject unscripted blockages or hazards; edges are dynamically penalized or invalidated and alternate corridors (or multimodal air-rescue pivots when surface corridors disconnect) are computed on the fly.
2. **Real 5-Agent LangGraph Orchestration with Tool Calls:**
   - Dedicated `StateGraph` coordinating five domain roles:
     1. `perception` — Ingests anonymized sensor streams & hazard telemetry.
     2. `risk_analyst` — Quantifies exposure zones, worker counts, and safety thresholds.
     3. `route_navigator` — Invokes live OSMnx/NetworkX graph solvers and detects corridor severance.
     4. `hitl_gate` — Suspends execution natively via LangGraph `interrupt()` and resumes via `Command(resume=...)` with full support for commander rejection and constraint-updated replanning.
     5. `dispatcher_and_audit` — Dispatches units, tracks mission resolution, and persists genuinely measured coordination & reroute latencies.
3. **True Server-Side Human-in-the-Loop Governance (`HITL-409`):**
   - Graph state is checkpointed in PostgreSQL (`PostgresSaver`). Authorizing or rejecting a bypass survives server restarts and prevents unauthorized autonomous overrides.
4. **PII Redaction & Zero Data Leakage:**
   - A server-side PII sanitizer scrubs raw personnel names, badge IDs, and sensitive identifiers *before* any telemetry payload reaches local Ollama or cloud LLM prompts, paired with strict RBAC (`COMMANDER` vs `OBSERVER`).
5. **Measured Audit & Compliance Reporting:**
   - Replaces static benchmark strings with real measured timestamps (hazard ingestion → solver runtime → HITL latency → dispatch resolution) exported in regulatory PDF layouts tailored to each site.

---

## 4. Operational Scenarios

RiskEngine maintains all three existing industrial scenarios while introducing a flagship fourth operational theater tailored for Dubai infrastructure:

| Scenario ID | Site / Theater | Geography | Primary & Cascading Crisis Flow | Compliance Authority |
| :--- | :--- | :--- | :--- | :--- |
| `mine-crisis` | Open-Cast Iron Ore Mine | Sandur Belt, Ballari, Karnataka | Bench slope displacement shear (`GEO-SENSOR 402`) + 150t haul truck rollover severing Route Alpha-4 (`Bravo-2` bypass) | DGMS |
| `flood-response` | Teesta Dam Glacial Flood | Teesta Stage III Dam, North Sikkim | GLOF river surge (`RADAR-GAUGE 09`) + Chungthang bridge washout severing ground corridor (`Sky-3` helicopter hoist pivot) | NDMA |
| `metro-collapse` | Namma Metro Pink Line | Dairy Circle Underground Cut, Bengaluru | Sub-surface hydrostatic TBM breach (`PIEZO-SENSOR 108`) + Hosur Rd sinkhole (`Marigowda-Bannerghatta` auxiliary ramp) | BMRCL |
| **`dubai-metro` *(New Flagship)*** | **Dubai Metro Blue Line Underground Cut** | **Dubai, UAE** | Subterranean excavation / structural tunnel breach + arterial surface corridor disruption with automated multi-agent rerouting | **RTA / Dubai Civil Defence (DCD)** |

---

## 5. Planned 6-Track Build Roadmap (`Module 0` – `Module 6`)

Development progresses sequentially through 7 scoped engineering modules (tracks `0` through `6`):

- **Module 0 — Shared Protocol & FastAPI Skeleton:** Define canonical WebSocket + REST event contracts between the React UI and Python backend, and bootstrap the isolated `backend/` FastAPI service shell.
- **Module 1 — Geospatial Graph & Dynamic Routing Engine:** Extract offline `.graphml` road networks via `OSMnx` for all scenarios and implement runtime `NetworkX` weighted A* / Dijkstra routing, dynamic edge-invalidation tools, and multimodal surface-disconnect fallback.
- **Module 2 — LangGraph 5-Agent Backend & WebSocket Streaming:** Build the `StateGraph` (`perception`, `risk_analyst`, `route_navigator`, `hitl_gate`, `dispatcher_and_audit`), native `interrupt()` / `Command(resume=...)` HITL checkpointing with reject-and-replan branching, dual-mode Ollama/cloud LLM adapter, and real-time WebSocket event streaming.
- **Module 3 — Persistence, Security & Live Injection APIs:** Provision PostgreSQL (`docker-compose.yml`), Alembic migrations, LangGraph `PostgresSaver`, JWT RBAC (`COMMANDER` / `OBSERVER`), server-side PII redaction sanitizer, and live hazard/telemetry REST injection endpoints.
- **Module 4 — Frontend Live Wiring & Interactive GIS:** Refactor `SimContext.tsx`, `GISMap.tsx`, `CommandLog.tsx`, `ApprovalModal.tsx`, and `ImpactReportModal.tsx` to stream live backend WebSocket events, enforce commander reject/replan actions, display measured latencies, and support arbitrary map click-to-block hazard injection.
- **Module 5 — Flagship Dubai Metro Blue Line Scenario & Compliance Audit:** Author the `Dubai Metro Blue Line` `.graphml` network, scenario telemetry/assets, and RTA / Dubai Civil Defence (DCD) compliance audit PDF output.
- **Module 6 — Automated Evaluation, Deployment & Submission Assets:** Build the automated `RiskBench` `pytest` evaluation harness (tool accuracy, PII leakage zero-tolerance, reject/replan recovery, graph connectivity), verify containerized deployment, and finalize championship submission materials.
