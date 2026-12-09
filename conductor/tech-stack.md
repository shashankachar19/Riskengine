# Technology Stack: RiskEngine

> **Rule:** All architectural changes or library additions during implementation must be reflected in this file before or alongside implementation.

---

## 1. Frontend Architecture (`src/` — Existing & Preserved)

| Component | Technology / Version | Purpose & Constraints |
| :--- | :--- | :--- |
| **UI Framework** | React `^19.3.0`, React DOM `^19.3.0` | Component tree, `SimContext` provider, live state rendering |
| **Language** | TypeScript `~6.0.2` (`strict: true`) | Shared event contracts matching backend WebSocket/REST schemas |
| **Build Tool** | Vite `^8.3.0` + `@vitejs/plugin-react` `^6.1.1` | Local HMR (`vite`) & production bundle (`vite build` → `dist/`) |
| **Styling System** | Tailwind CSS v4 (`@tailwindcss/vite` `^4.3.3`) | Locked 5-color Dune palette (`#442C1B`, `#E0D0B6`, `#CC9E4C`, `#6B2717`, `#8B9EA5`) in `index.css` |
| **GIS Map Engine** | Imperative Leaflet (`leaflet` `^1.9.4`, `@types/leaflet` `^1.9.22`) | **No `react-leaflet`**. Direct `L.map`, Esri World Imagery / Dark Gray Canvas tiles, `L.divIcon` SVG beacons, click-to-block hazard placement, dynamic polyline rerouting |
| **3D Digital Twin (Module 7)** | Procedural Three.js (`three` `^0.187.0`, `@types/three` `^0.187.0`) | Lazy-loaded `Mine3DTwin` scoped exclusively to `mine-crisis`: terraced open-pit terrain, `.graphml` road segments, `OrbitControls`, raycast click-to-block/CitizenIntel, and GPU `.dispose()` cleanup (zero external `.glb` files) |
| **Motion & Icons** | Framer Motion `^13.4.6`, `lucide-react` `^1.49.0` | UI transitions, HUD controls, paired with `SvgIcons.tsx` custom tactical reticle & vehicles |
| **Typography** | Google Fonts (`Outfit`, `JetBrains Mono`, `Inter`) | Preserved across UI headers, telemetry HUDs, logs, and compliance PDF exports |
| **Static Hosting Config** | Netlify (`netlify.toml`, `public/_redirects`) | Frontend static bundle deployment (`dist/` with SPA `200` fallback) |

### Planned Frontend Refactoring Scope (Modules 0, 4, 5)
- Refactor `src/store/SimContext.tsx` from hardcoded `setTimeout` chains into a typed REST + WebSocket client connected to FastAPI.
- Upgrade `GISMap.tsx` to render live solver polylines, support arbitrary map click-to-block hazard placement, and synchronize dynamic asset movements.
- Wire `CommandLog.tsx`, `ApprovalModal.tsx` (adding **Reject & Replan** with commander reason/feedback), and `ImpactReportModal.tsx` (true measured durations + RTA / Dubai Civil Defence PDF mode) to backend session state.

---

## 2. Backend & Multi-Agent Engine (`backend/` — Planned in Modules 0–3)

| Component | Technology | Specification & Role |
| :--- | :--- | :--- |
| **Runtime & Env** | Python `3.14` (`3.14.7` installed) in `backend/.venv` | Isolated virtual environment (`pip` / `venv`); strictly separate from Node toolchain |
| **Web & Real-Time API** | FastAPI + WebSockets (`uvicorn`, Pydantic v2) | Async REST endpoints for session/auth/hazard injection + bi-directional WebSocket channel streaming agent states & map updates |
| **Agent Orchestrator** | **LangGraph 1.x** (`StateGraph`) | Five-node stateful workflow: `perception` → `risk_analyst` → `route_navigator` → `hitl_gate` → `dispatcher_and_audit` |
| **Human-in-the-Loop** | LangGraph Native `interrupt()` / `Command(resume=...)` | Pauses graph execution at `hitl_gate`, persists state in PostgreSQL, and supports **Approve** or **Reject & Replan** cycles |
| **Dual-Mode LLM Adapter** | Configurable `.env` Provider Switch | **Local Dev / Air-Gapped:** Ollama `7B/8B` tool-calling model tuned for local **RTX 4050 6GB VRAM**<br>**Cloud Deploy:** Single `.env` toggle (`LLM_PROVIDER`) to a hosted cloud LLM endpoint with compatible structured tool calling |

---

## 3. Geospatial Graph & Routing Engine (Module 1)

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Map Graph Extraction** | **OSMnx** (offline build step) | Extracts real drivable OpenStreetMap road networks for Sandur (Ballari), Chungthang (Teesta), Dairy Circle (Bengaluru), and Dubai Metro Blue Line alignment into cached `.graphml` files |
| **Runtime Pathfinding** | **NetworkX** (weighted A* / Dijkstra) | Loads cached `.graphml` road graphs in memory with zero external API latency during emergencies |
| **Dynamic Edge Invalidation** | Custom Spatial Snap + Weight Multiplier / Removal | Snaps click-to-block coordinates or incident zones to nearest graph edges/nodes, severs compromised segments, and recomputes shortest safe paths |
| **Multimodal Fallback** | Disconnect Detection & Aerial Pivot Solver | If surface graph connectivity breaks completely (e.g., bridge washout in Teesta Flood), falls back cleanly to pre-validated aerial/helicopter vector corridor selection |

---

## 4. Persistence, Security & Privacy (Module 3)

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Relational Database** | PostgreSQL via `docker-compose.yml` | Stores operational sessions, incident logs, telemetry events, compliance audit metrics, and responder allocations |
| **Schema Migrations** | **Alembic** + SQLAlchemy (async) | Versioned database migrations replacing the pruned dummy `supabase/` SQL stub |
| **Agent Checkpointing** | LangGraph **`PostgresSaver`** | Durable server-side state persistence across `interrupt()` / `Command(resume=...)` pauses and service restarts |
| **Authentication & RBAC** | **JWT** (`COMMANDER` vs `OBSERVER`) | Enforces write/injection/HITL-override permissions (`COMMANDER`) vs read-only telemetry & report access (`OBSERVER`) |
| **PII Sanitizer Layer** | Deterministic Middleware / Prompt Redactor | Masks raw worker names, personal IDs, and sensitive PII into anonymized operational tokens (`WORKER_01`, aggregated counts) *before* data reaches any LLM prompt or trace |

---

## 5. Testing, Verification & Evaluation

| Scope | Tooling | Gate |
| :--- | :--- | :--- |
| **Frontend Static & Bundle Gate** | `npx tsc --noEmit` + `npm run build` | Mandatory zero-error gate after any frontend change |
| **Frontend Unit Tests (`Module 4+`)** | **Vitest** (`vitest` `^5.1.2`, `npm test`) | Unit tests for GeoJSON/Leaflet coordinate math, REST/WS client contracts, and RBAC/error normalization |
| **Backend Unit & API Tests** | `pytest` (run inside `backend/.venv`) | Required zero-failure gate for routing solvers, PII redaction, RBAC, and LangGraph checkpoint resume/reject paths |
| **Agent Eval Framework (`Module 6`)** | **`RiskBench`** (`pytest` suite) | Automated assertions covering tool-call correctness, 0% PII leakage into LLM prompts, reject-and-replan recovery, and multimodal disconnect handling |

---

## 6. Verified Local Host Environment Baseline

Verified on host workstation prior to Module 0 initialization:
- **Node.js:** `v26.12.1` | **npm:** `11.20.0`
- **Python:** `Python 3.14.7` *(use `python`, not `py`)*
- **Docker CLI:** `Docker version 29.9.1, build dfc520d`
- **Ollama CLI:** `0.40.6` *(hardware target: local RTX 4050 6GB GPU)*
- **Local Workspace Root:** `D:\Projects\Christ` (branch `dubai-mvp`)
