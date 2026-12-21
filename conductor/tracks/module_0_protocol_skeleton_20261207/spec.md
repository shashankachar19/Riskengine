# Track Specification: Module 0 — Shared Frontend-Backend Event Protocol & FastAPI Backend Skeleton

> **Track ID:** `module_0_protocol_skeleton_20261207`  
> **Track Type:** Feature / Foundation  
> **Branch:** `dubai-mvp`  
> **Verified Documentation Sources (Context7):** FastAPI (`/websites/fastapi_tiangolo`), Pydantic v2 (`/pydantic/pydantic`), Pydantic Settings (`/pydantic/pydantic-settings`)

---

## 1. Overview & Purpose

Module 0 establishes the shared typed communication contract (`shared/protocol.md`, `src/types/protocol.ts`, `backend/app/schemas/protocol.py`) and an isolated Python 3.14 FastAPI backend skeleton (`backend/`) for RiskEngine's transformation into a real multi-agent system.

Crucially, Module 0 builds the contract and FastAPI WebSocket/REST handshake **without altering any existing active React UI or `SimContext.tsx` behavior**, ensuring the current client-side demonstration stays 100% functional while preparing every subsequent module (`Modules 1–5`).

---

## 2. Functional Requirements

### 2.1 Shared Event & REST Protocol (`shared/protocol.md`)
Create `shared/protocol.md` serving as the canonical contract between the React UI (`src/`) and FastAPI server (`backend/`):
- Document REST endpoints:
  - **Module 0 Implemented:** `GET /api/health`
  - **Reserved for Modules 2–3 (Protocol Forward-Declaration):** `POST /api/incidents`, `POST /api/incidents/{incident_id}/hazard`, `POST /api/incidents/{incident_id}/hitl`, `GET /api/incidents/{incident_id}/audit`
- Document the WebSocket endpoint: `WS /ws/incidents/{incident_id}`
- Specify exact GeoJSON coordinate conventions (`[lng, lat]` in backend `ROUTE_COMPUTED` GeoJSON coordinates vs Leaflet `[lat, lng]` display order note for Module 4 adapter).
- Specify strict wire JSON formats for all **10 discriminated union events** (discriminated by `type`):

| Event `type` | Direction (Full System / Module 0) | Required Payload Fields |
| :--- | :--- | :--- |
| `SESSION_READY` | Server → Client | `event_id`, `incident_id`, `timestamp`, `scenario_id`, `protocol_version`, `llm_provider` (`"ollama" \| "cloud"`), `message` |
| `TELEMETRY_BREACH` | Server ↔ Client (Echo test in M0) | `event_id`, `incident_id`, `timestamp`, `sensor_id`, `metric_name`, `reading_value`, `unit`, `threshold_value`, `severity` (`"elevated" \| "critical" \| "extreme"`), `sector_id`, `exposed_workers_count` |
| `AGENT_THOUGHT` | Server ↔ Client | `event_id`, `incident_id`, `timestamp`, `agent_name` (`"Perception" \| "RiskAnalyst" \| "RouteNavigator" \| "FleetDispatcher" \| "AuditSafety"`), `step`, `summary` |
| `TOOL_CALL` | Server ↔ Client | `event_id`, `incident_id`, `timestamp`, `agent_name`, `tool_name`, `args_summary`, `result_summary`, `latency_ms` |
| `ROUTE_COMPUTED` | Server ↔ Client | `event_id`, `incident_id`, `timestamp`, `route_id`, `route_label`, `coordinates` (`[number, number][]` GeoJSON `[lng, lat]`), `distance_km`, `eta_seconds`, `mode` (`"ground" \| "aerial"`), `blocked_edges_count` |
| `HITL_REQUIRED` | Server ↔ Client | `event_id`, `incident_id`, `timestamp`, `protocol_code` (literal `"HITL-409"`), `proposal_summary`, `primary_vs_alternate_delta` (`{ primary_status, alternate_route_label, distance_delta_km, eta_delta_seconds, safety_notes }`) |
| `HITL_DECISION` | Client ↔ Server | `event_id`, `incident_id`, `timestamp`, `decision` (`"approve" \| "reject_replan"`), `commander_note` |
| `DISPATCH_CONFIRMED` | Server ↔ Client | `event_id`, `incident_id`, `timestamp`, `unit_id`, `unit_label`, `route_id`, `authorized_by` |
| `INCIDENT_RESOLVED` | Server ↔ Client | `event_id`, `incident_id`, `timestamp`, `response_time_s`, `replan_latency_s`, `tool_calls_count`, `audit_id`, `workers_accounted`, `casualties` |
| `ERROR` | Server → Client | `event_id`, `incident_id`, `timestamp`, `code`, `message`, `recoverable`, `details` (optional nullable string) |

### 2.2 Dual-Language Strongly Typed Schemas
1. **TypeScript (`src/types/protocol.ts`):**
   - Named exports only (matching `conductor/code_styleguides/typescript.md`, no default exports, no `any`).
   - Defines literal union types (`AgentName`, `LlmProvider`, `RouteMode`, `HitlDecisionType`, `TelemetrySeverity`, `RiskEngineEventType`), per-event interfaces, `PrimaryVsAlternateDelta`, `RiskEngineEvent` discriminated union, and `HealthResponse` interface (`status`, `version`, `llm_provider`).
2. **Python Pydantic v2 (`backend/app/schemas/protocol.py`):**
   - Package layout `backend/app/__init__.py`, `backend/app/schemas/__init__.py`, `backend/app/schemas/protocol.py`.
   - Defines corresponding Pydantic v2 `BaseModel` classes with `Literal[...]` discriminators, `ConfigDict(extra="forbid")` or strict validation, `Annotated[Union[...], Field(discriminator="type")]` (`RiskEngineEvent`), and `TypeAdapter(RiskEngineEvent)` for direct runtime JSON/dict parsing and validation.
   - `HealthResponse` Pydantic model matching the TypeScript `HealthResponse`.

### 2.3 Isolated Python 3.14 Backend Skeleton (`backend/`)
1. **Virtual Environment & Dependencies:**
   - Isolated virtual environment at `backend/.venv` built with local `Python 3.14.7`.
   - `backend/requirements.txt` pinning verified Python 3.14-compatible versions of:
     - `fastapi`
     - `uvicorn[standard]`
     - `pydantic`
     - `pydantic-settings`
     - `pytest`
     - `httpx` (required by FastAPI `TestClient`)
2. **Environment Configuration (`backend/.env.example` & `backend/app/config.py`):**
   - `backend/.env.example` documenting:
     - `APP_VERSION=0.1.0`
     - `LLM_PROVIDER=ollama` (`ollama | cloud`)
     - `OLLAMA_BASE_URL=http://localhost:11434`
     - `OLLAMA_MODEL=qwen2.5:7b-instruct` (placeholder for local 7B/8B tool-calling model)
     - `CLOUD_LLM_API_KEY=` (empty placeholder)
     - `CORS_ORIGINS=http://localhost:5173`
   - `backend/app/config.py` using `pydantic_settings.BaseSettings`, `SettingsConfigDict(env_file=".env", extra="ignore")`, and `Annotated[list[str], NoDecode, BeforeValidator(split_comma)]` so comma-separated `CORS_ORIGINS=http://localhost:5173` parses cleanly under Pydantic Settings 2.x without JSON-decode errors.
3. **FastAPI Application (`backend/app/main.py`):**
   - Configures `CORSMiddleware` using `settings.cors_origins` (default allowing `http://localhost:5173`, methods `["*"]`, headers `["*"]`).
   - `GET /api/health` returning `HealthResponse`:
     `{"status": "ok", "version": settings.app_version, "llm_provider": settings.llm_provider}`
   - `WS /ws/incidents/{incident_id}`:
     - Calls `await websocket.accept()`.
     - Immediately constructs and sends a validated `SESSION_READY` event via `model_dump(mode="json")`.
     - Enters a `while True` loop receiving text/JSON messages, validating incoming payloads against `RiskEngineEvent` (`TypeAdapter`), and echoing the validated canonical JSON payload back to the client.
     - Catches invalid JSON (`json.JSONDecodeError`) and schema validation errors (`pydantic.ValidationError`), returning a valid `ERROR` event JSON payload without crashing the WebSocket loop.
     - Gracefully handles `WebSocketDisconnect` cleanly.

### 2.4 Git Hygiene & Repository Boundaries
- Update root `.gitignore` to ignore `backend/.venv/`, `backend/__pycache__/`, `*.pyc`, and `.env` (including `.env.*` except `!.env.example` / `.env` rule cleanly matching existing `.gitignore`).
- **Strict Non-Modification Guarantee:** Existing frontend files (`src/store/SimContext.tsx`, `GISMap.tsx`, `CommandLog.tsx`, `ApprovalModal.tsx`, `ImpactReportModal.tsx`, `WelcomeModal.tsx`, `Header.tsx`, `ResourcePanel.tsx`, `HoverBottomNav.tsx`, `RightSidebarResizable.tsx`, `src/scenarios/*`, `src/components/icons/SvgIcons.tsx`) and gitignored local files (`context.md`, `resume_summary.md`, `RiskEngine_1.pptx`, `nec.md`, `old_map*.tsx`, `liquid-glass-*.tsx`) MUST NOT be modified or deleted.

---

## 3. Non-Functional Requirements

- **Python 3.14 Compatibility:** All packages listed in `backend/requirements.txt` must install and pass tests cleanly inside `backend/.venv` using Python `3.14.7`.
- **Style Compliance:** Backend Python code follows `conductor/code_styleguides/python.md` (type annotations, docstrings, <=80-100 char readability, clean imports). Frontend TypeScript follows `conductor/code_styleguides/typescript.md`.
- **No Persistent Dev Servers:** All verification commands exit cleanly (`npx tsc --noEmit`, `npm run build`, `pytest`).

---

## 4. Acceptance Criteria

1. `shared/protocol.md`, `src/types/protocol.ts`, `backend/app/schemas/protocol.py`, `backend/app/config.py`, `backend/app/main.py`, `backend/requirements.txt`, `backend/.env.example`, and `backend/tests/` exist cleanly.
2. `.gitignore` ignores `backend/.venv/`, `backend/__pycache__/`, `*.pyc`, and `.env`; gitignored local files and existing UI components under `src/` are untouched (`git diff` confirms zero modifications to active components).
3. `backend\.venv\Scripts\python -m pytest` passes all tests covering:
   - `GET /api/health` response payload (`status`, `version`, `llm_provider`) and CORS headers (`Origin: http://localhost:5173`)
   - `WS /ws/incidents/{incident_id}` automatic `SESSION_READY` handshake, round-trip validation of valid protocol payloads, and graceful `ERROR` event response on invalid payloads/JSON
   - Full serialization & deserialization parity across all 10 `RiskEngineEvent` types (`HITL-409` enforcement, strict enums, ISO timestamp JSON output) and `CORS_ORIGINS` comma-separated parsing.
4. `npx tsc --noEmit` and `npm run build` exit `0`.

---

## 5. Out of Scope for Module 0

- Installing LangGraph, OSMnx, NetworkX, PostgreSQL drivers, Alembic, or Ollama client libraries (`Modules 1–3`).
- Implementing route pathfinding, real multi-agent reasoning loops, PostgreSQL storage, JWT auth guards, or PII redaction (`Modules 1–3`).
- Refactoring `SimContext.tsx`, `GISMap.tsx`, or any UI components to consume `src/types/protocol.ts` (`Module 4`).
- Authoring the Dubai Metro Blue Line scenario or `RiskBench` evaluation suite (`Modules 5–6`).
