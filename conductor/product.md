# Product Definition: RiskEngine (Dubai Championship Edition)

> **Project Name:** RiskEngine  
> **Target Competition:** Dubai Chamber of Digital Economy — *Create AI Agents Championship*  
> **Competition Category:** Best Business AI Agent  
> **Target MVP Deadline:** Late December 2026 / January 2027  
> **Active Development Branch:** `dubai-mvp`

---

## 1. Executive Vision

**RiskEngine** is an Autonomous Multi-Agent Crisis Command Layer and live operational digital twin designed for safety-critical urban infrastructure, open-pit mining, and hydrological emergencies.

When primary crises strike—and cascading secondary failures sever evacuation corridors—legacy alerting dashboards overload human operators with raw sensor alarms. RiskEngine closes the **Sense → Understand → Decide → Coordinate → Adapt → Audit** loop by coupling deterministic geospatial graph routing, **7 specialized agent roles** across a **6-node LangGraph `StateGraph` + CitizenIntel intake**, PII-safe telemetry ingestion, jurisdiction-aware corridor clearance, and mandatory server-side **Human-in-the-Loop (HITL-409)** authorization.

### Baseline Context
- **Prior Prototype:** A client-side React/Vite/Leaflet prototype with scripted coordinate arrays and simulated timers.
- **Championship Production System (`dubai-mvp`):** Upgraded into a FastAPI + LangGraph 1.x + PostgreSQL/Alembic (`0003`) multi-agent orchestration platform with real `.graphml` pathfinding, an interactive 3D Three.js Open-Cast Mine Digital Twin (`Mine3DTwin`), `CitizenIntel` anti-spoofing intake, `CorridorClearance` dispatch, JWT RBAC, and the automated `RiskBench` evaluation suite (`24/24` passing).

---

## 2. Target Users & Roles

1. **Incident Commander (`COMMANDER` Role — JWT Protected)**
   - Senior control-room safety officer overseeing live operations, injecting/validating hazard alerts, inspecting AI-computed extraction vectors, and granting or rejecting **Protocol HITL-409** route overrides.
2. **Audit / Executive Observer (`OBSERVER` Role — JWT Protected)**
   - Site engineers, municipal inspectors, regulators (RTA, Dubai Civil Defence, DGMS, NDMA), and championship evaluators reviewing live telemetry logs, map/3D state, and compliance audit PDFs with strict HTTP `403` mutation protection.

---

## 3. Core Product Differentiators

1. **Live Dynamic Graph Rerouting & Click-to-Block Hazards:**
   - Uses offline `.graphml` road networks solved at runtime via **NetworkX** weighted A*: real OpenStreetMap networks for `dubai-metro-blue` and `flood-response`, plus an engineered spiral open-pit haul-road graph (`generate_mine_haul_graph.py`) for `mine-crisis`.
   - Operators click anywhere on the 2D Leaflet map or 3D Mine terrain to inject unscripted hazards; compromised edges are invalidated and alternate corridors (or multimodal `aerial_fallback` / `staging_extraction` pivots) are computed in milliseconds.
2. **7-Agent / 6-Node LangGraph Orchestration with `CitizenIntel` & `CorridorClearance`:**
   - **7 Agent Roles:** `Perception`, `RiskAnalyst`, `CitizenIntel`, `RouteNavigator`, `CorridorClearance`, `FleetDispatcher`, `AuditSafety`.
   - **6-Node `StateGraph`:** `perception` → `risk_analyst` → `route_navigator` → `hitl_gate` → `corridor_clearance` → `dispatcher_and_audit` (with conditional `reject_replan` loop back to `route_navigator`), paired with `CitizenIntel` REST intake (`>= 0.75` anti-spoofing confidence gate).
3. **True Server-Side Human-in-the-Loop Governance (`HITL-409`):**
   - Checkpointed via `AsyncPostgresSaver` (Postgres) or `InMemorySaver` (offline). `CorridorClearance` (`RTA_EC3_ITS`, `TELECOM_LAC`, `NDMA_SACHET_LAC`, `MINE_VHF_TETRA`, etc.) never executes until the `COMMANDER` approves.
4. **Zero-Leakage PII Firewall & Generic-Phrase Fake-Unit Guard:**
   - Scrubs Emirates IDs (`784-...`), Aadhaar numbers, phones, names, and prompt-injection payloads *before* LLM prompts or stored traces, while preserving GPS coordinates and ISO-8601 timestamps.
   - Prevents vague commander directives (`"some other available resources"`) from spawning synthetic fleet units via `is_generic_resource_phrase()`.
5. **Measured Dual-Clock Audit & Volumetric 3D Mine Twin:**
   - Separates server-measured `AI_COMPUTE` latency from `FIELD_OPS` timelines in regulatory PDF exports, and renders a physically carved 6-bench 3D open-pit quarry (`Mine3DTwin` + 5 CC0 `.glb` assets) for `mine-crisis`.

---

## 4. Operational Scenarios (3 Verified Theaters)

| Scenario ID | Site / Theater | Geography | Primary & Cascading Crisis Flow | Compliance Authority |
| :--- | :--- | :--- | :--- | :--- |
| `dubai-metro-blue` *(Flagship)* | **Dubai Metro Blue Line** | Dubai Creek / Festival City, UAE | Sabkha saline ingress (`PIEZO-DUBAI-07`, `16.2 bar`, `14/52` crew) + E44 arterial surface closure & `RTA MADINATI` / `DUBAI POLICE EYE` field reports | **RTA / Dubai Civil Defence (DCD)** |
| `mine-crisis` | **Open-Cast Iron Ore Mine** | Sandur Belt, Ballari, Karnataka | Bench slope displacement (`GEO-SENSOR-402`, `12.4 mm`, `17/42` crew) + West Spiral Haul Ramp blockage rerouting via East Switchback Emergency Ramp in 3D | **DGMS** |
| `flood-response` | **Teesta Dam Glacial Flood** | Chungthang, North Sikkim | GLOF river discharge surge (`RADAR-GAUGE-09`, `4,820 m³/s`, `24/58` crew) + Chungthang bridge washout (`aerial_fallback` helicopter or `staging_extraction` pivot) | **NDMA** |

---

## 5. Build Roadmap (`Module 0` – `Module 8`)

- **Module 0:** Shared Frontend–Backend Event Protocol & FastAPI Skeleton *(Complete)*
- **Module 1:** Real Geospatial Road Graphs & Dynamic Routing Solver *(Complete)*
- **Module 2:** Multi-Agent LangGraph 1.x Engine, True HITL-409 Checkpointing & Live WebSocket Streaming *(Complete)*
- **Module 3:** PostgreSQL Persistence, LangGraph Checkpointing, JWT RBAC, PII Firewall & Live Fault Injection APIs *(Complete)*
- **Module 4:** Live Frontend–Backend WebSocket Bridge, Click-to-Block GIS Rerouting, Tool-Call Logs & Real HITL/Audit UI *(Complete)*
- **Module 5:** Satellite/Tactical Map Overhaul, Constraint-Aware Replanning & Flagship Dubai Metro Blue Line Scenario *(Complete)*
- **Module 5B:** 3-Scenario Consolidation, Dual-Clock Field Timeline, Live Natural-Language Resource Sync & Playback Controls *(Complete)*
- **Module 6:** `CitizenIntel` Anti-Spoofing Intake & Jurisdiction-Aware `CorridorClearance` (`LAC` / `RTA EC3` / `SACHET` / `TETRA`) *(Complete)*
- **Module 7:** Procedural Three.js 3D Digital Twin & Engineered Spiral Haul-Road Graph for `mine-crisis` *(Complete)*
- **Module 8:** Final Copy Fixes, `RiskBench` 24-Case Evaluation Suite + Cost-per-Task Model, 24/7 Cloud Hosting Prep & Official Dubai Chamber Submission Kit *(Active)*
