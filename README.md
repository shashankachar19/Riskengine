# RiskEngine.

### Autonomous Multi-Agent Crisis Command Layer & Geospatial Digital Twin

[![License: MIT](https://img.shields.io/badge/License-MIT-CC9E4C.svg)](LICENSE)
[![React](https://img.shields.io/badge/React-19.3-442C1B.svg)](https://react.dev)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.165-8B9EA5.svg)](https://fastapi.tiangolo.com)
[![LangGraph](https://img.shields.io/badge/LangGraph-1.x-6B2717.svg)](https://www.langchain.com/langgraph)
[![RiskBench](https://img.shields.io/badge/RiskBench-24%2F24%20Pass-CC9E4C.svg)](docs/riskbench_report.md)

**RiskEngine** is an autonomous, human-governed crisis command platform built for safety-critical urban infrastructure, open-pit mining, and hydrological emergencies (**Dubai Chamber of Digital Economy — Create AI Agents Championship**, branch `dubai-mvp`). When cascading secondary failures sever primary evacuation routes, RiskEngine fuses sensor telemetry, PII-sanitized field reports, deterministic NetworkX road-graph routing, and mandatory **Protocol HITL-409** commander authorization before propagating jurisdiction-specific corridor clearances.

> *Simulated Telemetry & Agency Broadcasts Disclosure:* Sensor readings, responder movements, and outbound telecom/ITS agency dispatches (`RTA EC3`, `NDMA SACHET`, `DGMS VHF/TETRA`) are simulated digital-twin integrations; graph pathfinding, PII redaction, LangGraph checkpointing, RBAC, and compute latencies execute live.

---

## Operational Theaters (3 Verified Digital Twins)

| Site ID | Theater & Geography | Primary Threat | Graph Topology & Twin | Compliance Authority |
| :--- | :--- | :--- | :--- | :--- |
| `dubai-metro-blue` *(Flagship)* | **Dubai Metro Blue Line** — Dubai Creek / Festival City, UAE (`25.19°N, 55.38°E`) | Sabkha saline ingress (`PIEZO-DUBAI-07`, `16.2 bar`, `14/52` crew) + E44 arterial closure | 2D Leaflet GIS (`dubai-metro-blue.graphml`: `3,644` nodes, `7,463` edges) | **RTA / Dubai Civil Defence (DCD)** |
| `mine-crisis` | **Open-Cast Iron Ore Mine** — Sandur Belt, Ballari, KA (`15.08°N, 76.55°E`) | Bench shear failure (`GEO-SENSOR-402`, `12.4 mm`, `17/42` crew) + West Spiral haul-ramp blockage | **3D Three.js Mine Twin** (`Mine3DTwin.tsx` + 5 CC0 `.glb` rigs, carved spiral ledges & berms; `mine-crisis.graphml`: `152` nodes, `312` edges) | **DGMS** |
| `flood-response` | **Teesta Dam Glacial Flood** — Chungthang, North Sikkim (`27.60°N, 88.64°E`) | GLOF surge (`RADAR-GAUGE-09`, `4,820 m³/s`, `24/58` crew) + Chungthang bridge washout | 2D Leaflet GIS + multimodal `aerial_fallback` / `staging_extraction` pivot (`flood-response.graphml`: `42` nodes, `86` edges) | **NDMA** |

---

## 7-Agent / 6-Node LangGraph Architecture

RiskEngine separates deterministic geospatial math and security enforcement from LLM reasoning across **7 specialized agent roles** (`Perception`, `RiskAnalyst`, `CitizenIntel`, `RouteNavigator`, `CorridorClearance`, `FleetDispatcher`, `AuditSafety`) orchestrated via a **6-node LangGraph `StateGraph`** plus REST/WebSocket intake:

```mermaid
flowchart LR
    EXT["CitizenIntel Intake (POST /citizen-report)<br/>PII Scrub + >=0.75 Anti-Spoofing Gate"] -->|verified corridor hit| RN
    S["START"] --> P["perception<br/>(Perception)"]
    P --> R["risk_analyst<br/>(RiskAnalyst)"]
    R --> RN["route_navigator<br/>(RouteNavigator + FleetDispatcher)"]
    RN --> HG["hitl_gate<br/>(Protocol HITL-409 Interrupt)"]
    HG -->|reject_replan + NL constraints| RN
    HG -->|approve| CC["corridor_clearance<br/>(CorridorClearance: LAC + EC3/SACHET/TETRA)"]
    CC --> DA["dispatcher_and_audit<br/>(FleetDispatcher + AuditSafety)"]
    DA --> E["END"]
```

- **Protocol HITL-409 & Reject-and-Replan:** Execution pauses natively via LangGraph `interrupt()` (`InMemorySaver` offline or `AsyncPostgresSaver` with Postgres) until an authenticated `COMMANDER` approves or submits natural-language constraints (`reject_replan` → `TacticalPlanDecision` with generic-phrase fake-unit guard and `llm_max_tokens=384`).
- **Zero-Leakage PII Firewall:** Scrubs Emirates IDs (`784-...`), Aadhaar numbers, phone numbers, names, and prompt-injection strings *before* LLM prompts or persisted traces, while preserving GPS coordinates and ISO-8601 timestamps.
- **JWT RBAC & Dual-Clock Audit:** Enforces `COMMANDER` vs. read-only `OBSERVER` (`403` on mutations), multi-tenant isolation, and printable Dune-styled compliance PDFs separating server-measured `AI_COMPUTE` latency from `FIELD_OPS` timelines.

---

## 3D Open-Cast Mine Digital Twin (`mine-crisis`)

- Lazy-loaded **Three.js** scene (`Mine3DTwin.tsx`) mounted exclusively for `mine-crisis` (zero Leaflet bleed).
- Physically carved 6-bench quarry terrain (`sampleMineRoadCarveField`), raised downhill DGMS rock safety berms (`buildHaulRoadBermCurbsMesh`), and engineered spiral haul-road splines synchronized 1:1 with `mine-crisis.graphml` (`backend/scripts/generate_mine_haul_graph.py`).
- Loads 5 CC0 `.glb` assets (`public/models/`) with `DRACOLoader` (`public/draco/`), directional sun shadows, raycast 3D click-to-block hazard injection, and full GPU `.dispose()` cleanup.

---

## RiskBench Evaluation Summary

Automated 24-case deterministic + adversarial evaluation suite (`backend/evals/run_riskbench.py`):

| Category | Passed / Total | Avg Latency (ms) | Coverage |
| :--- | :---: | :---: | :--- |
| `spatial_physics_3d_spiral` | **4 / 4** | `242.95` | Real `.graphml` detours, aerial fallback, mine spiral bounds & East Switchback bypass |
| `nl_constraints_fleet_obedience` | **4 / 4** | `3.48` | Multi-unit exclusions, external additions, fake-unit guard, Teesta aerial negation |
| `citizen_intel_anti_spoofing` | **4 / 4** | `49.71` | `<0.75` noise rejection vs. `>=0.75` verified reroute (`DUBAI POLICE EYE`, `RTA MADINATI`, `ERSS DIAL-112`, `PIT RADIO`) |
| `corridor_clearance_governance` | **4 / 4** | `34.73` | Pre-HITL gate + RTA EC3 / NDMA SACHET / DGMS VHF-TETRA channel & KPI verification |
| `pii_firewall_zero_leakage` | **4 / 4** | `0.11` | Emirates ID, Aadhaar, phones, names, prompt injections; zero GPS/ISO false positives |
| `rbac_tenant_dual_clock` | **4 / 4** | `126.30` | `OBSERVER` 403, cross-tenant isolation, `52/42/58` crew parity, `AI_COMPUTE` vs. `FIELD_OPS` |

Full results & Cost-per-Task model: [docs/riskbench_report.md](docs/riskbench_report.md) · [docs/riskbench_results.json](docs/riskbench_results.json).

---

## Local Quickstart & 24/7 Cloud Hosting

### Local Development (`dev:local` Unified Port `:8000`)
1. Copy `.env.example` to `.env` (defaults to Profile A local Ollama `hermes3:8b`, or set Profile B `LLM_PROVIDER=gemini` with API keys / `LLM_PROVIDER=mock` offline).
2. **One-Step Launch (Recommended — runs migrations, FastAPI `:8000`, and Vite `:5173`):**
   ```powershell
   .\scripts\start-dev.ps1
   ```
   Optional LLM override: `.\scripts\start-dev.ps1 -LlmProvider mock` (or `ollama` / `gemini`).
3. **Or run Backend & Frontend manually (Python 3.12+ / 3.14 & Node 18+):**
   ```powershell
   backend\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
   backend\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --reload
   ```
   In a second terminal:
   ```powershell
   npm install
   npm run dev
   ```
   Optional PostgreSQL (`docker-compose.yml`): `docker compose up -d`.
4. **Offline Verification Gates:**
   ```powershell
   backend\.venv\Scripts\python.exe -m backend.evals.run_riskbench
   backend\.venv\Scripts\python.exe -m pytest backend\tests -v
   npm test -- --run
   npx --no-install tsc --noEmit
   npm run build
   ```

### 24/7 Cloud Run + Vercel Hosting
- **Backend (`backend/Dockerfile`):** Build from repository root so `backend/alembic.ini`, `backend/app/routing/graphs/`, and `backend.app.main:app` resolve cleanly:
  ```bash
  docker build -f backend/Dockerfile -t riskengine-api .
  ```
  Startup runs `alembic -c backend/alembic.ini upgrade head` then launches `uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8080} --forwarded-allow-ips='*'` (supports `LLM_PROVIDER=cloud` or `mock` on Cloud Run / Render / Railway with WebSocket TLS termination).
- **Frontend (`vercel.json`):** Deploy repo root to Vercel with `VITE_API_BASE_URL` and `VITE_WS_BASE_URL` pointing to the deployed backend (`vercel.json` includes SPA fallback rewrites).

---

## Championship Submission Kit

- [AI Agent Business Canvas (12 Sections)](docs/submission/business_canvas.md)
- [13-Prompt Agent Card](docs/submission/agent_card.md)
- [12-Slide Pitch Deck Blueprint](docs/submission/pitch_deck_blueprint.md)
- [120s Demo & 6-Min Pitch Video Scripts](docs/submission/video_scripts.md)
