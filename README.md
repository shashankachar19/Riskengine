# RiskEngine.

### Autonomous Multi-Agent Crisis Command Layer & Geospatial Digital Twin

![React](https://img.shields.io/badge/React-19.3-442C1B.svg)
![FastAPI](https://img.shields.io/badge/FastAPI-0.165-8B9EA5.svg)
![LangGraph](https://img.shields.io/badge/LangGraph-1.x-6B2717.svg)
![Three.js](https://img.shields.io/badge/Three.js-0.187-442C1B.svg)
[![RiskBench](https://img.shields.io/badge/RiskBench-24%2F24%20Pass-CC9E4C.svg)](docs/riskbench_report.md)

**RiskEngine** is an autonomous, human-governed crisis command platform built for safety-critical urban infrastructure, open-pit mining, and hydrological emergencies (**Dubai Chamber of Digital Economy — Create AI Agents Championship**). When cascading secondary failures sever primary evacuation routes, RiskEngine fuses sensor telemetry, PII-sanitized public/operator reports, deterministic NetworkX road-graph routing, a 3-layer adversarial guardrail pipeline, and mandatory **Protocol HITL-409** commander authorization before propagating jurisdiction-specific corridor clearances.

> **Simulated Telemetry & Agency Broadcasts Disclosure:** Sensor readings, responder movements, and outbound telecom/ITS agency dispatches (`RTA EC3`, `NDMA SACHET`, `DGMS VHF/TETRA`) are simulated digital-twin integrations; graph pathfinding, PII redaction, LangGraph checkpointing, RBAC, and compute latencies execute live.

---

## Operational Theaters (3 Verified Digital Twins)

| Site ID | Theater & Geography | Primary Threat | Graph Topology & Twin | Compliance Authority |
| :--- | :--- | :--- | :--- | :--- |
| `dubai-metro-blue` *(Flagship)* | **Dubai Metro Blue Line** — Dubai Creek / Festival City, UAE (`25.19°N, 55.38°E`) | Tunnel flood & water-pressure breach (`14/52` crew exposed) + E44 arterial closure | 2D Leaflet GIS (`dubai-metro-blue.graphml`: `3,644` nodes, `7,463` edges) | **RTA / Dubai Civil Defence (DCD)** |
| `mine-crisis` | **Open-Cast Iron Ore Mine** — Sandur Belt, Ballari, KA (`15.08°N, 76.55°E`) | Bench shear rockslide (`17/42` crew exposed) + West Spiral haul-ramp blockage | **3D Three.js Mine Twin** (polar concentric terraced pit, continuous sloped spiral ramps & 5 CC0 `.glb` rigs; `mine-crisis.graphml`: `152` nodes, `312` edges) | **DGMS** |
| `flood-response` | **Teesta Valley Hydro Dam** — Chungthang, North Sikkim (`27.60°N, 88.64°E`) | Glacial flood surge (`24/58` crew exposed) + Chungthang bridge washout | 2D Leaflet GIS + multimodal `aerial_fallback` / `staging_extraction` pivot (`flood-response.graphml`: `42` nodes, `86` edges) | **NDMA** |

---

## 7-Agent / 6-Node LangGraph Architecture

RiskEngine separates deterministic geospatial math, safety guardrails, and persistence from LLM reasoning across **7 specialized agent roles** (`Perception`, `RiskAnalyst`, `CitizenIntel`, `RouteNavigator`, `CorridorClearance`, `FleetDispatcher`, `AuditSafety`) orchestrated via a **6-node LangGraph `StateGraph`** plus REST/WebSocket intake:

```mermaid
flowchart LR
    EXT["CitizenIntel Intake (POST /citizen-reports)<br/>PII Scrub + >=0.75 Anti-Spoofing Gate"] -->|verified corridor hit| RN
    S["START"] --> P["perception<br/>(Perception)"]
    P --> R["risk_analyst<br/>(RiskAnalyst)"]
    R --> RN["route_navigator<br/>(RouteNavigator + FleetDispatcher)"]
    RN --> HG["hitl_gate<br/>(Protocol HITL-409 Interrupt)"]
    HG -->|reject_replan + NL constraints| RN
    HG -->|approve| CC["corridor_clearance<br/>(CorridorClearance: Alert Zones + Agency Channels)"]
    CC --> DA["dispatcher_and_audit<br/>(FleetDispatcher + AuditSafety)"]
    DA --> E["END"]
```

- **Protocol HITL-409 & Dynamic Replan:** Pauses natively via LangGraph `interrupt()` (`InMemorySaver` offline or `AsyncPostgresSaver` with Postgres) until an authenticated `COMMANDER` approves or sends natural-language constraints (`reject_replan` → `TacticalPlanDecision`). Reopening a `RESOLVED` incident on live road-blockage clicks recalculates a cumulative bypass around all active blockages.
- **JWT RBAC & Dual-Clock Audit:** Enforces `COMMANDER` vs. read-only `OBSERVER` (`403` on mutations), multi-tenant isolation, and printable Dune-styled compliance PDFs separating server-measured `AI_COMPUTE` latency from `FIELD_OPS` timelines.

---

## Dual-Mode LLM Architecture

RiskEngine switches cleanly between local unlimited testing, resilient live-demo cloud failover, and deterministic offline CI via `LLM_PROVIDER` in `.env` (see `.env.example`):

| Profile | `LLM_PROVIDER` | Configuration | Behavior |
| :--- | :--- | :--- | :--- |
| **Profile A — Local Testing** | `ollama` | `OLLAMA_MODEL=hermes3:8b`, `llm_max_tokens=384` | Unlimited offline local inference with fast structured JSON output. |
| **Profile B — Live Demo / Cloud** | `gemini` | `GEMINI_API_KEYS=key1,key2,...`, `GEMINI_MODELS=gemini-3.5-flash-lite,gemini-3.8-flash,gemini-4-hydrogen,gemma-4-31b-it` | Thread-safe round-robin key pool + ordered model waterfall with `reasoning_effort="low"`, `gemini_cooldown_s=65s` on HTTP `429`, `401/403` slot disable, Gemma `response_format` fallback, and a **`12.0s` total per-plan failover budget**. |
| **Profile C — Offline CI / Tests** | `mock` | Zero network calls | Deterministic tactical parser for `pytest`, `RiskBench`, and smoke tests. |

- Safe diagnostics on `GET /api/health` expose `llm_provider`, `llm_mode_label`, `llm_configured_keys` (integer count only, zero secrets), and `llm_models`.
- Verify live connectivity in seconds with:
  ```powershell
  backend\.venv\Scripts\python.exe -m backend.scripts.test_llm_connection
  ```
  (Pass `--provider mock` for an offline check.)

---

## 3-Layer Adversarial Guardrail & PII Pipeline

Every commander directive and field report passes through deterministic defense-in-depth before touching routing or LLM providers:

1. **Layer 1 — Pre-LLM Input Guardrail (`backend/app/security/guardrails.py`):** Classifies inputs into `ALLOW`, `BLOCK_PROMPT_INJECTION`, `BLOCK_UNSAFE_OVERRIDE`, or `BLOCK_OUT_OF_SCOPE` (intent-gated operational allowlist). Blocked inputs make **0 LLM calls**, never burn `MAX_REPLAN_CYCLES (5)`, preserve prior route and `replan_latency_s`, overwrite stale badges, and display `DIRECTIVE REFUSED — ACTIVE PLAN UNCHANGED` in the approval modal.
2. **Layer 2 — Hardened System Prompt & XML Delimiters (`backend/app/agents/llm.py`):** Role-locked system prompt wrapping untrusted commander and citizen strings inside `<commander_directive>` and `<citizen_context>` delimiters.
3. **Layer 3 — Post-LLM Validator & PII Firewall (`llm.py` + `sanitizer.py`):**
   - Validates `selected_unit_id` against the active site roster, reconciles `tactical_summary` / `safety_rationale` / badges to the single final assigned unit, drops non-road `avoid_keywords` (weather/hazard nouns, firefighting gear, raw coordinates), and blocks hallucinated unit exclusions on pure road blockages.
   - Deterministically redacts Emirates IDs (`784-...`), Aadhaar numbers, phones, emails, tokens, labeled names, and action-verb standalone person names (e.g., `"Call Rajesh at ..."`, while keeping `"Call Police"` / `"Call Ambulance"` intact) with zero false positives on GPS coordinates or ISO timestamps.

---

## 3D Open-Cast Mine Twin & Universal 8-Type Unit Library

- **3D Quarry Digital Twin (`src/components/Mine3DTwin.tsx`):** Lazy-loaded **Three.js** scene mounted exclusively for `mine-crisis`, featuring a polar concentric terraced quarry mesh, horizontal iron-ore strata rock textures, instanced scree boulders, raking directional shadows (`THREE.PCFShadowMap`), and raycast 3D click-to-block hazard injection with full GPU `.dispose()` cleanup.
- **Wall-Hugging Spiral Haul Roads (`West Spiral` + `East Switchback`):** Continuous sloped 3D road decks with solid support embankments and earthen safety berms synchronized 1:1 with `mine-crisis.graphml` (`backend/scripts/generate_mine_haul_graph.py`) — zero vertical cliff drops and zero road-segment clipping.
- **Universal 8-Type Emergency Unit Library (`src/utils/unitArchetypes.ts`, `src/utils/mine3dUnitLibrary.ts`):** Consistent custom 2D Leaflet SVG markers and 3D Three.js models across all 3 scenarios: `ambulance`, `fire_truck`, `extraction_bus`, `helicopter`, `drone` (quadcopter UAV), `heavy_recovery` (road-scaled recovery truck; mining excavators stay stationary on benches), `utility_pump`, and `rescue_boat`. Explicit commander requests (e.g., `"deploy fire engines first and next ambulance"`, `"send a rescue boat"`) add, route, and animate the requested unit directly without creating bogus `Avoid: fire` tags.
- **Hover-First Dune UI:** Locked 5-color Dune palette (`#442C1B`, `#E0D0B6`, `#CC9E4C`, `#6B2717`, `#8B9EA5` — zero green/emerald/teal/cyan in UI), plain-English Activity Log and Impact Report, collapsible Map Legend, and anti-collapse sticky tooltips on both 2D Leaflet and 3D Three.js views.

---

## Verification & RiskBench Summary

Latest verified offline checks on `master`:
- **Pytest:** `160 passed` (`backend/tests`)
- **RiskBench:** `24/24 passed (100.0%)`
- **Vitest:** `16` test files, `74 passed`
- **TypeScript & Build:** `tsc --noEmit` exit `0`, `vite build` clean
- **Palette Check:** `0` forbidden green/emerald/teal/cyan classes or hexes in non-test `src/`

| RiskBench Category | Passed / Total | Avg Latency (ms) | Coverage |
| :--- | :---: | :---: | :--- |
| `spatial_physics_3d_spiral` | **4 / 4** | `232.40` | Real `.graphml` detours, aerial fallback, mine spiral bounds & East Switchback bypass |
| `nl_constraints_fleet_obedience` | **4 / 4** | `4.50` | Multi-unit exclusions, external additions, fake-unit guard, Teesta aerial negation |
| `citizen_intel_anti_spoofing` | **4 / 4** | `38.77` | `<0.75` noise rejection vs. `>=0.75` verified reroute (`DUBAI POLICE EYE`, `RTA MADINATI`, `ERSS DIAL-112`, `PIT RADIO`) |
| `corridor_clearance_governance` | **4 / 4** | `32.79` | Pre-HITL gate + RTA EC3 / NDMA SACHET / DGMS VHF-TETRA channel & KPI verification |
| `pii_firewall_zero_leakage` | **4 / 4** | `0.11` | Emirates ID, Aadhaar, phones, names, prompt injections; zero GPS/ISO false positives |
| `rbac_tenant_dual_clock` | **4 / 4** | `148.87` | `OBSERVER` 403, cross-tenant isolation, `52/42/58` crew parity, `AI_COMPUTE` vs. `FIELD_OPS` |

Full results & Cost-per-Task model: [docs/riskbench_report.md](docs/riskbench_report.md) · [docs/riskbench_results.json](docs/riskbench_results.json).

---

## Local Quickstart & 24/7 Cloud Hosting

### Local Development (Unified Port `:8000`)
1. Copy `.env.example` to `.env` and select Profile A (`ollama`), Profile B (`gemini`), or `mock`.
2. **One-Step Launch (Recommended — runs Alembic migrations, FastAPI `:8000`, and Vite `:5173`):**
   ```powershell
   .\scripts\start-dev.ps1
   ```
   Optional provider override: `.\scripts\start-dev.ps1 -LlmProvider mock` (or `ollama` / `gemini`).
3. **Or run manually (two terminals):**
   ```powershell
   $env:PYTHONPATH = "."
   backend\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
   backend\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --reload
   ```
   ```powershell
   npm install
   npm run dev -- --port 5173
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
  Startup runs `alembic -c backend/alembic.ini upgrade head` then launches `uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8080} --forwarded-allow-ips='*'` (supports `LLM_PROVIDER=gemini`, `cloud`, or `mock` with WebSocket TLS termination).
- **Frontend (`vercel.json`):** Deploy repo root to Vercel with `VITE_API_BASE_URL` and `VITE_WS_BASE_URL` pointing to the deployed backend (`vercel.json` includes SPA fallback rewrites).

---

## Repository Structure

```text
├── backend/
│   ├── alembic/             # SQLAlchemy 2.x migrations (0001–0003)
│   ├── app/
│   │   ├── agents/          # 6-node LangGraph graph, dual-mode LLM client, tools, WS/REST orchestrator
│   │   ├── db/              # Models, session factory, tenant-scoped repository
│   │   ├── routers/         # /api/auth, /api/incidents, /api/routing, /api/sites
│   │   ├── routing/         # NetworkX solver, site configs, offline .graphml road graphs
│   │   ├── schemas/         # Canonical Pydantic v2 REST/WS protocol schemas
│   │   └── security/        # JWT RBAC, 3-layer guardrails, PII firewall
│   ├── evals/               # RiskBench 24-case evaluation harness
│   ├── scripts/             # Graph generation & LLM connectivity smoke test
│   ├── tests/               # 160 offline pytest checks
│   └── Dockerfile           # Cloud Run / Render container image
├── docs/
│   ├── riskbench_report.md  # Generated RiskBench scorecard & cost model
│   ├── riskbench_results.json
│   └── submission/          # Business canvas, agent card, pitch deck, video scripts
├── public/
│   ├── draco/               # Draco WASM decoders
│   └── models/              # 5 CC0 .glb mine & rescue rigs + manifest/attribution
├── scripts/
│   └── start-dev.ps1        # Unified local dev launcher (:8000 <-> :5173)
├── shared/protocol.md       # Cross-stack REST/WS contract
├── src/
│   ├── components/          # CommandCenter, GISMap, Mine3DTwin, HUD, modals, unit icons
│   ├── scenarios/           # Dubai Metro, Ballari Mine, Teesta Hydro Dam configs
│   ├── services/            # Typed REST/WS client
│   ├── store/               # SimContext (AbortController + epoch-guarded live state)
│   └── utils/               # Plain-English scrubber, 8-type unit library, 3D helpers
└── conductor/               # Module 0–8 engineering specs & completion history
```

---

## Championship Submission Kit

- [AI Agent Business Canvas (12 Sections)](docs/submission/business_canvas.md)
- [13-Prompt Agent Card](docs/submission/agent_card.md)
- [12-Slide Pitch Deck Blueprint](docs/submission/pitch_deck_blueprint.md)
- [120s Demo & 6-Min Pitch Video Scripts](docs/submission/video_scripts.md)
