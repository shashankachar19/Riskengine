# Implementation Plan: Module 3 — PostgreSQL Persistence, LangGraph Checkpointing, JWT RBAC, PII Firewall & Live Fault Injection APIs

> **Track ID:** `module_3_persistence_security_20261207`  
> **Branch:** `dubai-mvp`  
> **Specification:** [spec.md](./spec.md)  
> **Workflow:** [../../workflow.md](../../workflow.md)

---

## Phase 1: Dependencies, Docker Compose, SQLAlchemy 2.x ORM, Alembic & Swappable Checkpointer (TDD)

- [x] Task: Install and pin Module 3 Python 3.14 database & JWT dependencies inside `backend/.venv` `d823b92`
  - [x] Install `sqlalchemy`, `alembic`, `pyjwt`, `psycopg[binary,pool]` (falling back to pure-Python `psycopg` + `psycopg-pool` if `cp314` binary wheels fail on Windows), and `langgraph-checkpoint-postgres` (network enabled for install step only)
  - [x] Pin resolved package versions in `backend/requirements.txt` and update `.gitignore` (`*.db`, `*.sqlite*`)

- [x] Task: Provision `docker-compose.yml`, `config.py`, SQLAlchemy 2.x models, Alembic migrations, and repository (`Red` -> `Green`) `f109a9e`
  - [x] Create root `docker-compose.yml` (`postgres:16-alpine` `riskengine-db` service + healthcheck + named volume) and update `backend/app/config.py` + `backend/.env.example` (`DATABASE_URL`, `JWT_SECRET_KEY`, `JWT_ALGORITHM`, `JWT_EXPIRE_MINUTES`, `ENABLE_DEMO_AUTH`)
  - [x] Write failing ORM, Alembic migration (`alembic upgrade head` against temp SQLite), and repository tests in `backend/tests/test_security_and_persistence.py` (`Red`)
  - [x] Implement `backend/app/db/__init__.py`, `backend/app/db/models.py` (5 ORM tables), `backend/app/db/session.py`, `backend/app/db/repository.py`, and initialize `backend/alembic.ini` + `backend/alembic/env.py` + `0001_initial_schema.py` (`Green`)
  - [x] Update `get_checkpointer()` (plus FastAPI lifespan setup/teardown hooks) in `backend/app/agents/graph.py` to select `AsyncPostgresSaver` for PostgreSQL URLs and `InMemorySaver` for offline SQLite mode; verify offline `pytest` green

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: f109a9e]

---

## Phase 2: PII & Prompt-Injection Firewall + HS256 JWT RBAC & Tenant Isolation (TDD)

- [x] Task: Build deterministic PII redaction & prompt-injection firewall (`Red` -> `Green` in `backend/tests/test_security_and_persistence.py`) `70e6350`
  - [x] Write failing tests verifying detection/redaction of labeled worker names, emails, phones, Emirates IDs (`784-YYYY-NNNNNNN-C`), badges, and API tokens (`[PII_*_N]`), plus prompt-injection stripping on `commander_note` that preserves valid routing directives and increments `pii_redactions_count`
  - [x] Implement `backend/app/security/__init__.py` and `backend/app/security/sanitizer.py`, and integrate sanitization prior to LLM prompts and tool trace logging in `backend/app/agents/tools.py` & `backend/app/agents/graph.py`
  - [x] Confirm tests prove zero raw PII ever reaches LLM prompt inputs or persisted `agent_tool_traces`

- [x] Task: Implement signed JWT authentication, RBAC dependencies & tenant isolation (`Red` -> `Green`) `70e6350`
  - [x] Write failing auth & RBAC tests covering `POST /api/auth/demo-token`, missing/expired JWT `401`, `OBSERVER` `403` on mutating endpoints & WS `HITL_DECISION`, and cross-tenant `403` isolation across Tenant A vs Tenant B
  - [x] Implement `backend/app/security/auth.py`, `backend/app/schemas/security.py`, and `backend/app/routers/auth.py` (mounted in `backend/app/main.py`)
  - [x] Wire `get_current_user` / `require_commander` across `/api/incidents/*` and `WS /ws/incidents/{incident_id}` (`?token=` query or `Authorization: Bearer`), keeping `GET /api/health`, `/api/routing/*`, and `/api/auth/demo-token` accessible cleanly
  - [x] Update `backend/tests/test_main.py` and `backend/tests/test_agents.py` to authenticate via test JWT fixtures so all existing + new tests pass offline

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: 70e6350]

---

## Phase 3: Database-Backed Orchestrator, Telemetry/Blockage Injection & Audit APIs + Parity Gates (TDD)

- [x] Task: Write failing DB-backed lifecycle, fault-injection & audit endpoint tests in `backend/tests/test_security_and_persistence.py` (`Red`) `951b291`
  - [x] Add end-to-end offline tests for `POST /api/incidents/{id}/telemetry` (below-threshold persistence vs threshold breach auto-triggering `HITL-409`)
  - [x] Add tests for `POST /api/incidents/{id}/inject-blockage` verifying live click-to-block recomputation on `.graphml` graphs, WS event streaming, and clean halt at `HITL-409`
  - [x] Add persistence & audit tests verifying `incidents`, `telemetry_events`, `agent_tool_traces`, `hitl_decisions`, and `GET /api/incidents/{id}/audit` serve accurate DB-backed records including `pii_redactions_count` (even after clearing in-memory orchestrator cache)

- [x] Task: Refactor `IncidentOrchestrator` & expand `backend/app/routers/incidents.py` + protocol types (`Green`) `951b291`
  - [x] Refactor `backend/app/agents/service.py` to persist every incident creation, telemetry reading, tool trace, HITL decision, redaction count, and final resolution via `IncidentRepository`
  - [x] Implement `POST /api/incidents/{id}/telemetry`, `POST /api/incidents/{id}/inject-blockage`, and `GET /api/incidents/{id}/audit` in `backend/app/routers/incidents.py` + Pydantic v2 schemas in `backend/app/schemas/incidents.py`
  - [x] Extend `src/types/protocol.ts` and `shared/protocol.md` with matching `AuthRole`, `AuthTokenResponse`, `InjectBlockageRequest`, `TelemetryIngestionRequest`, and `AuditReportResponse` types (zero React UI component edits)

- [x] Task: Run final boundary audit & cross-stack verification gates `951b291`
  - [x] Confirm zero edits to existing React UI components or scenario files (`SimContext.tsx`, `GISMap.tsx`, `src/scenarios/*.ts`, etc.)
  - [x] Run full offline `backend\.venv\Scripts\python -m pytest -v` suite across all 5 test modules (`test_protocol.py`, `test_main.py`, `test_routing.py`, `test_agents.py`, `test_security_and_persistence.py`)
  - [x] Run `npx --no-install tsc --noEmit` and `npm run build` cleanly (`exit 0`) and confirm zero background dev servers remain running

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: 951b291]
