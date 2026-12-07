# Implementation Plan: Module 0 — Shared Frontend-Backend Event Protocol & FastAPI Backend Skeleton

> **Track ID:** `module_0_protocol_skeleton_20261207`  
> **Branch:** `dubai-mvp`  
> **Specification:** [spec.md](./spec.md)  
> **Workflow:** [../../workflow.md](../../workflow.md)

---

## Phase 1: Repository Hygiene, Python 3.14 Environment & Shared Protocol Contract

- [x] Task: Update `.gitignore` for Python backend secrets and artifacts `ca2a96f`
  - [x] Add `backend/.venv/`, `backend/__pycache__/`, `*.pyc`, `**/__pycache__/`, and `.env` (preserving `.env.example` tracking) to root `.gitignore`
  - [x] Verify existing gitignored local files (`context.md`, `resume_summary.md`, `RiskEngine_1.pptx`, `nec.md`, `old_map*.tsx`, `liquid-glass-*.tsx`) remain untouched

- [x] Task: Bootstrap isolated Python 3.14 virtual environment and dependency manifest `ca2a96f`
  - [x] Create `backend/.venv` using local Python `3.14.7` (`python -m venv backend\.venv`)
  - [x] Install `fastapi`, `uvicorn[standard]`, `pydantic`, `pydantic-settings`, `pytest`, and `httpx` inside `backend/.venv` and verify clean installation on Python 3.14.7
  - [x] Pin resolved package versions into `backend/requirements.txt` and author `backend/.env.example` (`LLM_PROVIDER=ollama`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `CORS_ORIGINS=http://localhost:5173`, `APP_VERSION=0.1.0`)

- [x] Task: Author canonical REST & WebSocket contract in `shared/protocol.md` `ca2a96f`
  - [x] Document REST endpoints (`GET /api/health` active in Module 0; forward-declared `POST /api/incidents`, `/hazard`, `/hitl`, `/audit` routes for Modules 2–3)
  - [x] Document `WS /ws/incidents/{incident_id}` handshake, JSON echo/validation contract, GeoJSON `[lng, lat]` coordinate standard, and all 10 discriminated event payloads (`SESSION_READY`, `TELEMETRY_BREACH`, `AGENT_THOUGHT`, `TOOL_CALL`, `ROUTE_COMPUTED`, `HITL_REQUIRED`, `HITL_DECISION`, `DISPATCH_CONFIRMED`, `INCIDENT_RESOLVED`, `ERROR`)

- [x] Task: Author strictly typed TypeScript protocol definitions in `src/types/protocol.ts` `ca2a96f`
  - [x] Define matching named exports (`AgentName`, `LlmProvider`, `RouteMode`, `HitlDecisionType`, `TelemetrySeverity`, `PrimaryVsAlternateDelta`, all 10 event interfaces, `RiskEngineEvent` union, and `HealthResponse`) matching `conductor/code_styleguides/typescript.md`
  - [x] Run `npx tsc --noEmit` to confirm zero TypeScript compilation errors and confirm no existing UI component under `src/` was modified

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: ca2a96f]

---

## Phase 2: Pydantic v2 Protocol Schemas & Settings Config (TDD)

- [~] Task: Write failing unit tests for Pydantic v2 protocol schemas and settings (`Red`)
  - [ ] Create `backend/app/__init__.py`, `backend/app/schemas/__init__.py`, `backend/tests/__init__.py`, and `backend/tests/test_protocol.py`
  - [ ] Add unit tests asserting round-trip JSON serialization (`model_dump(mode="json")` / `TypeAdapter(RiskEngineEvent).validate_json(...)`) and exact schema field parity for all 10 events
  - [ ] Add negative validation tests verifying invalid `agent_name`, wrong `protocol_code` (must equal `"HITL-409"`), invalid `decision`, or unknown event `type` raise `ValidationError`
  - [ ] Add unit tests verifying `Settings` parses comma-separated `CORS_ORIGINS=http://localhost:5173` (and multiple origins) cleanly via `NoDecode` + `BeforeValidator`
  - [ ] Run `backend\.venv\Scripts\python -m pytest` and confirm expected failure prior to implementation

- [ ] Task: Implement `backend/app/config.py` and `backend/app/schemas/protocol.py` (`Green`)
  - [ ] Implement `Settings` in `backend/app/config.py` using `pydantic_settings.BaseSettings`, `SettingsConfigDict`, `NoDecode`, and comma-split validator per Context7 Pydantic Settings docs
  - [ ] Implement all 10 Pydantic v2 event models + `RiskEngineEvent` discriminated union (`Field(discriminator="type")`) + `RISK_ENGINE_EVENT_ADAPTER = TypeAdapter(RiskEngineEvent)` + `HealthResponse` in `backend/app/schemas/protocol.py`
  - [ ] Run `backend\.venv\Scripts\python -m pytest` and confirm all schema and config tests pass

- [ ] Task: Refactor schemas and settings to adhere to `conductor/code_styleguides/python.md`
  - [ ] Ensure complete type annotations, module/class docstrings, clean import grouping, and zero duplicated base fields
  - [ ] Re-run `backend\.venv\Scripts\python -m pytest` to confirm green suite

- [ ] Task: Phase Verification & Checkpoint (Refer to workflow.md)

---

## Phase 3: FastAPI Skeleton, CORS, Health & WebSocket Endpoint (TDD & Final Gate)

- [ ] Task: Write failing API & WebSocket integration tests (`Red`)
  - [ ] Create `backend/tests/test_main.py` using FastAPI `TestClient`
  - [ ] Write test for `GET /api/health` verifying `200 OK`, `status == "ok"`, `version`, `llm_provider`, and `Access-Control-Allow-Origin` header for `http://localhost:5173`
  - [ ] Write test for `WS /ws/incidents/{incident_id}` verifying immediate receipt of valid `SESSION_READY` payload matching the requested `incident_id`
  - [ ] Write tests verifying inbound valid protocol events (e.g., `TELEMETRY_BREACH`, `HITL_DECISION`) validate and echo cleanly, while invalid JSON or invalid schema fields return a structured `ERROR` event without closing/crashing the socket session
  - [ ] Run `backend\.venv\Scripts\python -m pytest` and confirm expected failures prior to writing `backend/app/main.py`

- [ ] Task: Implement FastAPI application in `backend/app/main.py` (`Green`)
  - [ ] Configure `FastAPI` instance with `CORSMiddleware` wired to `settings.cors_origins`
  - [ ] Implement `GET /api/health` returning `HealthResponse`
  - [ ] Implement `@app.websocket("/ws/incidents/{incident_id}")`: accept connection, emit initial `SESSION_READY` JSON, loop reading frames, validate incoming JSON with `RISK_ENGINE_EVENT_ADAPTER.validate_python(...)` (handling `json.JSONDecodeError` / `ValidationError` by emitting a structured `ERROR` payload), and catch `WebSocketDisconnect` cleanly
  - [ ] Run `backend\.venv\Scripts\python -m pytest` and verify all tests pass

- [ ] Task: Run full end-to-end track verification gates and boundary audit
  - [ ] Confirm `git branch --show-current` is `dubai-mvp` and confirm zero edits inside `src/store/SimContext.tsx`, `src/components/`, or `src/scenarios/`
  - [ ] Run `backend\.venv\Scripts\python -m pytest` inside `backend/.venv` and verify 0 failures
  - [ ] Run `npx tsc --noEmit` and `npm run build` and verify 0 errors
  - [ ] Confirm zero background dev server processes (`npm run dev`, `uvicorn`) are left running

- [ ] Task: Phase Verification & Checkpoint (Refer to workflow.md)
