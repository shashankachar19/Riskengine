# Technology Stack: RiskEngine

> **Rule:** All architectural changes or library additions during implementation must be reflected in this file before or alongside implementation.

---

## 1. Frontend Architecture (`src/`)

| Component | Technology / Version | Purpose & Constraints |
| :--- | :--- | :--- |
| **UI Framework** | React `^19.3.0`, React DOM `^19.3.0` | Component tree, `SimContext` live REST/WebSocket state provider |
| **Language** | TypeScript `~6.0.2` (`strict: true`) | Shared protocol contracts in `src/types/protocol.ts` matching Pydantic v2 schemas |
| **Build Tool** | Vite `^8.3.0` + `@vitejs/plugin-react` `^6.1.1` | Local HMR (`vite`) & production bundle (`vite build` → `dist/`) |
| **Styling System** | Tailwind CSS v4 (`@tailwindcss/vite` `^4.3.3`) | Locked 5-color Dune palette (`#442C1B`, `#E0D0B6`, `#CC9E4C`, `#6B2717`, `#8B9EA5`) in `index.css`; zero green/emerald/teal/cyan UI tokens |
| **2D GIS Map Engine** | Imperative Leaflet (`leaflet` `^1.9.4`, `@types/leaflet` `^1.9.22`) | **No `react-leaflet`**. Direct `L.map`, Satellite / Dark Tactical tiles, `L.divIcon` SVG beacons, click-to-block hazard placement, dynamic polyline rerouting (`dubai-metro-blue`, `flood-response`) |
| **3D Mine Digital Twin** | Three.js (`three` `^0.187.0`, `@types/three` `^0.187.0`) + `GLTFLoader` + `DRACOLoader` | Lazy-loaded `Mine3DTwin` scoped exclusively to `mine-crisis`: physically carved 6-bench pit terrain + raised DGMS rock safety berms synchronized with `mine-crisis.graphml`, `OrbitControls`, raycast click-to-block/CitizenIntel, 5 CC0 `.glb` rigs in `public/models/` (`manifest.json`), `public/draco/` decoder, and full GPU `.dispose()` cleanup |
| **Shared Map HUD** | `src/components/MapHudOverlays.tsx` | Corner-safe HUD shared across 2D `GISMap` and 3D `Mine3DTwin` (telemetry, `CitizenIntel`, playback speed, hazard injection) |
| **Motion & Icons** | Framer Motion `^13.4.6`, `lucide-react` `^1.49.0` | UI transitions, HUD controls, paired with `SvgIcons.tsx` custom tactical reticle & vehicles |
| **Typography** | Google Fonts (`Outfit`, `JetBrains Mono`, `Inter`) | Preserved across UI headers, telemetry HUDs, logs, and compliance PDF exports |
| **24/7 Cloud Hosting** | Vercel (`vercel.json`) + Netlify fallback (`netlify.toml`, `public/_redirects`) | Static Vite bundle deployment (`dist/` with SPA `/index.html` rewrite) |

---

## 2. Backend & Multi-Agent Engine (`backend/`)

| Component | Technology | Specification & Role |
| :--- | :--- | :--- |
| **Runtime & Env** | Python `3.14.7` locally (`backend/.venv`) / `python:3.12-slim` container (`backend/Dockerfile`) | Isolated backend runtime; container builds from repo root and runs `alembic -c backend/alembic.ini upgrade head` + `uvicorn` |
| **Web & Real-Time API** | FastAPI `0.165.2` + Uvicorn `0.56.0` + Pydantic `2.14.4` | REST endpoints (`/api/auth`, `/api/routing`, `/api/sites`, `/api/incidents`, `/api/health`) + authenticated `/ws/incidents/{incident_id}` WebSocket stream |
| **Agent Orchestrator** | **LangGraph `1.2.25`** (`StateGraph`) | **7 agent roles** (`Perception`, `RiskAnalyst`, `CitizenIntel`, `RouteNavigator`, `CorridorClearance`, `FleetDispatcher`, `AuditSafety`) across a **6-node `StateGraph`** (`perception` → `risk_analyst` → `route_navigator` → `hitl_gate` → `corridor_clearance` → `dispatcher_and_audit`) |
| **Human-in-the-Loop** | LangGraph Native `interrupt()` / `Command(resume=...)` | Pauses execution at `hitl_gate`, persists state across restarts, and supports **Approve** (unlocking `corridor_clearance`) or **Reject & Replan** cycles |
| **Tri-Mode LLM Adapter** | Configurable `LLM_PROVIDER` (`ollama` / `cloud` / `mock`) | **Local Sovereign:** Ollama `qwen2.5:7b-instruct` (`llm_max_tokens=384`)<br>**Cloud Deploy:** OpenAI-compatible API (`CLOUD_LLM_API_KEY`, `CLOUD_LLM_MODEL`)<br>**Offline Eval:** Deterministic `MockCrisisChatModel` |

---

## 3. Geospatial Graph & Routing Engine

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Road & Haul Graphs** | **OSMnx `2.2.0`** + `backend/scripts/generate_mine_haul_graph.py` | Cached offline `.graphml` networks: `dubai-metro-blue.graphml` (`3,644` nodes, `7,463` edges), `flood-response.graphml` (`42` nodes, `86` edges), and engineered spiral `mine-crisis.graphml` (`152` nodes, `312` edges with `elev_m`) |
| **Runtime Pathfinding** | **NetworkX `3.7`** (weighted A* + penalty multipliers) | Zero-external-API in-memory routing with road-name avoidance (`avoid_keywords`), spatial snapping, and edge invalidation |
| **Multimodal Contingency** | Disconnect Detection & `aerial_fallback` / `staging_extraction` | Pivots to helicopter hoist (`AIR-1`) when ground access disconnects, or non-aerial staging (`SDRF-STG` / `NDRF-BOAT`) when commander negates aerial |

---

## 4. Persistence, Security & Privacy

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Relational Database** | PostgreSQL 16 (`docker-compose.yml` / Managed Cloud) or SQLite (local dev) | Stores tenants, incidents, telemetry events, tool traces, HITL decisions, `citizen_reports_json`, and `corridor_clearance_json` |
| **Schema Migrations** | **Alembic `1.20.1`** + SQLAlchemy `2.1.10` | Versioned migrations `0001` → `0002` → `0003_citizen_reports_and_clearance` |
| **Agent Checkpointing** | LangGraph **`AsyncPostgresSaver`** (`langgraph-checkpoint-postgres 3.2.1`) / `InMemorySaver` | Durable server-side state persistence across `HITL-409` pauses |
| **Authentication & RBAC** | **PyJWT `2.15.1`** (`COMMANDER` vs. `OBSERVER`) | Enforces write/injection/HITL-override permissions (`COMMANDER`) vs. read-only access (`OBSERVER`, HTTP `403` on mutations) + tenant isolation |
| **PII Firewall** | Deterministic Redactor (`backend/app/security/sanitizer.py`) | Masks Emirates IDs (`784-...`), Aadhaar, phones, names, secrets, and prompt-injection strings before LLM prompts/logs while preserving GPS coords & ISO timestamps |

---

## 5. Testing, Verification & Evaluation (`RiskBench`)

| Scope | Tooling | Gate |
| :--- | :--- | :--- |
| **Frontend Static & Bundle Gate** | `npx --no-install tsc --noEmit` + `npm run build` | Mandatory zero-error gate after any frontend change |
| **Frontend Unit Tests** | **Vitest `5.1.2`** (`npm test -- --run`) | Geo math, REST/WS client contracts, 3D projection/scene helpers, citizen feed adapter, and Dune PDF audit tests (`46/46` passing) |
| **Backend Unit & API Tests** | **pytest `9.2.0`** (`backend\.venv\Scripts\python.exe -m pytest backend\tests -v`) | Routing solvers, PII redaction, RBAC, LangGraph checkpointing, `CitizenIntel`, `CorridorClearance`, and `RiskBench` gate |
| **Agent Evaluation Suite** | **`RiskBench`** (`backend/evals/run_riskbench.py`, `scenarios.json`) | **24/24** deterministic & adversarial cases across 6 categories + Cost-per-Task model (`docs/riskbench_report.md`, `docs/riskbench_results.json`) |
| **Palette Compliance Gate** | Non-test `src/` grep | Zero hits for `emerald-`, `green-`, `teal-`, `cyan-`, `#10b981`, `#059669`, `#047857`, `#065f46`, `#34d399`, `#38bdf8` |
