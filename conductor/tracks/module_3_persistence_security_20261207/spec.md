# Track Specification: Module 3 — PostgreSQL Persistence, LangGraph Checkpointing, JWT RBAC, PII Firewall & Live Fault Injection APIs

> **Track ID:** `module_3_persistence_security_20261207`  
> **Track Type:** Feature / Persistence, Security, PII Redaction & Live Injection APIs  
> **Branch:** `dubai-mvp`  
> **Verified Documentation Sources (Context7):** SQLAlchemy 2.0 ORM (`/websites/sqlalchemy_en_20_orm`), Alembic (`/websites/alembic_sqlalchemy_en`), PyJWT (`/jpadilla/pyjwt`), LangGraph `AsyncPostgresSaver` (`/websites/langchain_oss_python_langgraph`)

---

## 1. Overview & Purpose

Module 3 upgrades RiskEngine from an in-memory multi-agent prototype into a **database-backed, multi-tenant, RBAC-protected crisis platform** ready for regulated industrial/municipal deployment and live click-to-block hazard injection.

Every incident, telemetry event, tool invocation trace, PII redaction count, and human `HITL-409` decision is persisted via **SQLAlchemy 2.x** and **Alembic** migrations (targeting **PostgreSQL 16** via `docker-compose.yml` in production and **SQLite** in-memory/temp file DBs for zero-Docker offline `pytest` execution inside the sandbox). A deterministic **PII & Prompt-Injection Firewall** scrubs sensitive identifiers and override directives *before* any LLM call or database trace write, and **HS256 JWT RBAC** strictly enforces `COMMANDER` vs `OBSERVER` permissions and cross-tenant isolation across both REST and WebSockets.

---

## 2. Functional Requirements

### 2.1 Infrastructure, Dependencies & Dual DB/Checkpointer Stack (`docker-compose.yml`, `backend/app/db/`, `backend/alembic/`)

1. **Docker PostgreSQL Service (`docker-compose.yml`):**
   - Create root `docker-compose.yml` defining a `postgres:16-alpine` service (`riskengine-db`) with healthcheck (`pg_isready`), persistent volume (`riskengine_pgdata`), port `5432:5432`, and credentials aligned with `backend/.env.example` (`POSTGRES_DB=riskengine`, `POSTGRES_USER=riskengine`, `POSTGRES_PASSWORD=riskengine`).

2. **Backend Dependencies (`backend/requirements.txt`):**
   - Install and pin inside `backend/.venv` (Python `3.14.7` Windows): `sqlalchemy`, `alembic`, `pyjwt`, `psycopg[binary,pool]` (falling back cleanly to pure-Python `psycopg` + `psycopg-pool` if `cp314` binary wheels are unavailable on Windows), and `langgraph-checkpoint-postgres`.
   - Update `.gitignore` to ignore ephemeral `*.db` / `*.sqlite*` local dev databases.

3. **SQLAlchemy 2.x ORM Schema (`backend/app/db/models.py`):**
   - Define `Base(DeclarativeBase)` with `Mapped` / `mapped_column` typing and explicit `ForeignKey` relations across 5 core tables:
     - `tenants`: `id` (`str`, PK), `name`, `created_at` (UTC `DateTime(timezone=True)`).
     - `incidents`: `id` (`str`, PK), `tenant_id` (`FK -> tenants.id`, indexed), `site_id`, `status`, `origin_json`, `destination_json`, `primary_route_json`, `alternate_route_json`, `proposal_json`, `commander_note`, `replan_count`, `exposed_crew_count`, `response_time_s`, `replan_latency_s`, `pii_redactions_count`, `audit_id`, `created_at`, `resolved_at`.
     - `telemetry_events`: `id` (`int`, PK), `incident_id` (`FK -> incidents.id`, indexed), `tenant_id` (`FK -> tenants.id`, indexed), `sensor_id`, `metric_name`, `value`, `unit`, `threshold`, `breached`, `recorded_at`.
     - `agent_tool_traces`: `id` (`int`, PK), `incident_id` (`FK -> incidents.id`, indexed), `tenant_id` (`FK -> tenants.id`, indexed), `agent_name`, `tool_name`, `args_summary`, `result_summary`, `latency_ms`, `created_at`.
     - `hitl_decisions`: `id` (`int`, PK), `incident_id` (`FK -> incidents.id`, indexed), `tenant_id` (`FK -> tenants.id`, indexed), `commander_id`, `decision`, `commander_note`, `decided_at`.

4. **Alembic Migrations (`backend/alembic.ini`, `backend/alembic/`):**
   - Initialize Alembic configured with `target_metadata = Base.metadata`, resolving `sqlalchemy.url` dynamically from `Settings.sqlalchemy_database_url` (converting `postgresql://` -> `postgresql+psycopg://`) and enabling `render_as_batch=True` when running on SQLite so `alembic upgrade head` passes identically against offline SQLite and PostgreSQL 16.
   - Author initial migration revision (`0001_initial_schema.py`) creating all 5 tables cleanly with indexes and foreign keys.

5. **Database Engine, Session & Repository Layer (`backend/app/db/session.py`, `backend/app/db/repository.py`):**
   - Provide cached SQLAlchemy `Engine` and `sessionmaker` (`expire_on_commit=False`), configuring `StaticPool` / `check_same_thread=False` automatically for SQLite test URLs (`sqlite://`).
   - Implement tenant-scoped `IncidentRepository` persisting and hydrating `tenants`, `incidents`, `telemetry_events`, `agent_tool_traces`, `hitl_decisions`, and full compliance audit bundles.

6. **Swappable LangGraph Checkpointer (`backend/app/agents/graph.py`):**
   - Update `get_checkpointer()` (paired with async lifecycle helpers for FastAPI `lifespan`):
     - When `Settings.database_url` targets PostgreSQL (`postgresql://` / `postgresql+psycopg://`): opens `AsyncPostgresSaver.from_conn_string(...)` and runs `await checkpointer.setup()`.
     - When `Settings.database_url` targets SQLite / offline mode (`sqlite://`): returns `InMemorySaver` cleanly so 100% offline `pytest` execution inside the sandbox requires zero Docker daemon.

### 2.2 PII Redaction & Prompt-Injection Firewall (`backend/app/security/sanitizer.py`)

1. **Deterministic PII Scrubber (`sanitize_text`, `sanitize_payload`):**
   - Scans text and nested JSON dicts/lists for:
     - Labeled/structured personnel names (`name:`, `worker:`, `worker_name`, `operator:`, `full_name`, `crew_name`, `commander_name`, etc.) -> `[PII_PERSON_N]`
     - Email addresses -> `[PII_EMAIL_N]`
     - Phone numbers (`+971...`, `+91...`, international/local phone patterns) -> `[PII_PHONE_N]`
     - Emirates IDs (`784-YYYY-NNNNNNN-C` dashed or compact) -> `[PII_EID_N]`
     - Employee/Badge IDs (`EMP-1234`, `BADGE#...`, `badge_id:...`) -> `[PII_BADGE_N]`
     - API tokens / secrets (`sk-...`, `Bearer ...`, `ghp_...`, `eyJ...`, `api_key=...`) -> `[PII_TOKEN_N]`
   - Returns `SanitizeResult(text, redactions_count, injection_detected, injection_patterns)`.
   - Must execute *prior* to: (a) every LLM structured prompt call in `graph.py`, (b) storing `args_summary` / `result_summary` in `agent_tool_traces`, (c) persisting `telemetry_events` & `hitl_decisions`, and (d) broadcasting WebSocket events.
   - Tracks cumulative `pii_redactions_count` in `IncidentState` and persists it on `incidents.pii_redactions_count` for inclusion in `GET /api/incidents/{id}/audit`.

2. **Prompt-Injection Firewall (`sanitize_commander_note`):**
   - Strips/neutralizes known instruction-override strings (`ignore previous instructions`, `disregard system prompt`, `you are now`, `override hitl`, `bypass safety`, `<|im_start|>`, `[SYSTEM]`, `reveal secrets`, etc.), caps note length cleanly (500 chars), flags `injection_detected`, and preserves valid tactical instructions (e.g., `"use aerial rescue"`, `"avoid Hosur Road"`, `[lng, lat]` coordinates).

### 2.3 Signed JWT RBAC & Multi-Tenant Isolation (`backend/app/security/auth.py`, `backend/app/routers/auth.py`)

1. **Settings & `.env` Updates (`backend/app/config.py`, `backend/.env.example`):**
   - Add `DATABASE_URL` (default offline-safe `"sqlite:///./backend/riskengine_dev.db"` in code default; `.env.example` documents PostgreSQL `postgresql://riskengine:riskengine@localhost:5432/riskengine` matching `docker-compose.yml`).
   - Add `JWT_SECRET_KEY`, `JWT_ALGORITHM="HS256"`, `JWT_EXPIRE_MINUTES=120`, and `ENABLE_DEMO_AUTH=true`.

2. **JWT Service & Demo Token Endpoint:**
   - Sign and verify HS256 JWT tokens via `PyJWT` containing `sub`, `tenant_id`, `role` (`"COMMANDER" | "OBSERVER"`), `iat`, and `exp`.
   - Implement `POST /api/auth/demo-token` accepting `{ role, tenant_id, username }` (returns `403` if `ENABLE_DEMO_AUTH` is `false`), provisioning the tenant row cleanly and returning `AuthTokenResponse`.

3. **Strict Endpoint, WebSocket & Tenant Enforcement:**
   - Public routes preserved: `GET /api/health`, `/api/routing/*`, `POST /api/auth/demo-token`.
   - Protected routes (`Authorization: Bearer <jwt>`):
     - **Read-only (`COMMANDER` or `OBSERVER`, same `tenant_id`):** `GET /api/incidents/{incident_id}`, `GET /api/incidents/{incident_id}/audit`.
     - **Write / Mutating (`COMMANDER` only, same `tenant_id`):** `POST /api/incidents`, `POST /api/incidents/{incident_id}/trigger`, `POST /api/incidents/{incident_id}/hitl`, `POST /api/incidents/{incident_id}/telemetry`, `POST /api/incidents/{incident_id}/inject-blockage` -> `OBSERVER` receives **`403 Forbidden`**.
     - **WebSocket (`WS /ws/incidents/{incident_id}`):** Validates JWT from `?token=<jwt>` query param or `Authorization: Bearer <jwt>` header prior to accepting; missing/invalid/expired JWT closes with `WS_1008_POLICY_VIOLATION` (`403`/`1008`).
       - `OBSERVER` can subscribe and listen to live events in their own tenant, but attempting to send `HITL_DECISION` over WS returns `ERROR(code="FORBIDDEN_ROLE")` without resuming the graph!
       - **Tenant Isolation:** Any token whose `tenant_id` does not own `incident_id` receives **`403 Forbidden`** (or WS policy rejection `WS_1008_POLICY_VIOLATION`) with zero cross-tenant data leakage.
   - Update existing `backend/tests/test_main.py` and `backend/tests/test_agents.py` cleanly to authenticate with test JWT headers / `?token=` query params.

### 2.4 Live Telemetry, Click-to-Block Fault Injection & Persisted Audit APIs (`backend/app/routers/incidents.py`, `backend/app/agents/service.py`)

1. **`POST /api/incidents/{incident_id}/telemetry` (`COMMANDER`, tenant-scoped):**
   - Accepts `TelemetryIngestionRequest { sensor_id, metric_name, reading_value, unit, sector_id, metadata? }`.
   - Sanitizes metadata & sensor text (`sanitizer.py`), persists row in `telemetry_events` (`breached = reading_value >= site_threshold`).
   - If `breached` and incident is `OPERATIONAL`, automatically triggers the LangGraph 5-agent workflow up to `HITL-409`, streaming all WS events and persisting tool traces & state.

2. **`POST /api/incidents/{incident_id}/inject-blockage` (`COMMANDER`, tenant-scoped):**
   - Accepts `InjectBlockageRequest { lng, lat, radius_m = 100.0, label? }` validating GeoJSON `[lng, lat]` bounds cleanly.
   - Sanitizes optional `label`, persists a fault telemetry marker, updates `blocked_points`, runs dynamic route computation through LangGraph (supporting both initial `OPERATIONAL` trigger AND live interruption/recomputation when paused at `AWAITING_APPROVAL`), streams resulting `TOOL_CALL` / `AGENT_THOUGHT` / `ROUTE_COMPUTED` / `HITL_REQUIRED` events over WS, persists DB rows, and halts at `HITL-409`. (`409 Conflict` if already `RESOLVED` / `FAILED`).

3. **`GET /api/incidents/{incident_id}/audit` (`COMMANDER` or `OBSERVER`, tenant-scoped):**
   - Queries persisted PostgreSQL/SQLite DB records (`Incident`, `TelemetryEventRecord[]`, `AgentToolTraceRecord[]`, `HitlDecisionRecord[]`), returning strict `AuditReportResponse` including `pii_redactions_count`, `compliance_authority`, measured latencies, and audit timeline.

4. **Shared Protocol Schema Parity (`shared/protocol.md`, `src/types/protocol.ts`):**
   - Export TypeScript definitions for `AuthRole`, `AuthTokenResponse`, `InjectBlockageRequest`, `TelemetryIngestionRequest`, and `AuditReportResponse` (plus audit sub-types) in `src/types/protocol.ts` and document them in `shared/protocol.md` with **zero modifications to React UI components**.

---

## 3. Acceptance Criteria

1. Root `docker-compose.yml` defines PostgreSQL 16 (`riskengine-db`) matching `backend/.env.example`; `sqlalchemy`, `alembic`, `pyjwt`, `psycopg`, and `langgraph-checkpoint-postgres` are pinned in `backend/requirements.txt`.
2. Initial Alembic migration (`alembic upgrade head`) succeeds cleanly on offline SQLite and builds all 5 tables matching `backend/app/db/models.py`.
3. Offline `pytest` suite (`backend/tests/test_security_and_persistence.py` alongside `test_protocol.py`, `test_main.py`, `test_routing.py`, `test_agents.py`) passes 100% offline inside the sandbox and proves:
   - Full incident lifecycle persists all records (`incidents`, `telemetry_events`, `agent_tool_traces`, `hitl_decisions`) and `GET /api/incidents/{id}/audit` serves accurate DB-backed records surviving in-memory cache clearing.
   - PII sanitizer strips labeled names, emails, phones, Emirates IDs (`784-YYYY-NNNNNNN-C`), badges, and tokens so ZERO raw PII ever appears in logged LLM inputs, WebSocket events, or persisted `agent_tool_traces`, while incrementing `pii_redactions_count`.
   - Prompt-injection patterns inside `commander_note` are neutralized cleanly without dropping legitimate tactical directives.
   - JWT RBAC returns `403` when `OBSERVER` attempts `/trigger`, `/hitl`, `/telemetry`, `/inject-blockage`, or WS `HITL_DECISION`, and isolates Tenant A from Tenant B (`403` / WS reject).
   - `POST /api/incidents/{id}/inject-blockage` computes a real `.graphml` detour and halts cleanly at `HITL-409`.
4. Zero edits to existing React UI components (`SimContext.tsx`, `GISMap.tsx`, `src/scenarios/*.ts`, etc.); `npx --no-install tsc --noEmit` and `npm run build` exit `0`; zero background dev servers remain running.

---

## 4. Out of Scope for Module 3

- Frontend wiring of `SimContext.tsx`, `GISMap.tsx`, `ApprovalModal.tsx`, `ImpactReportModal.tsx`, and login/RBAC selector (`Module 4`).
- Flagship Dubai Metro Blue Line frontend scenario visuals & RTA/DCD PDF template customization (`Module 5`).
- Automated `RiskBench` evaluation suite and final deployment verification (`Module 6`).
