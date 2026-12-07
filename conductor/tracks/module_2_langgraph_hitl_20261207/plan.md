# Implementation Plan: Module 2 — Multi-Agent LangGraph 1.x Engine, True HITL-409 Checkpointing & Live WebSocket Streaming

> **Track ID:** `module_2_langgraph_hitl_20261207`  
> **Branch:** `dubai-mvp`  
> **Specification:** [spec.md](./spec.md)  
> **Workflow:** [../../workflow.md](../../workflow.md)

---

## Phase 1: Dependencies, Config Expansion, Unified LLM Adapter & Deterministic Tools (TDD)

- [x] Task: Install and verify LangGraph 1.x & LangChain packages in `backend/.venv` (Python 3.14.7) `022840b`
  - [x] Install `langgraph`, `langchain-core`, and `langchain-openai` inside `backend/.venv` (with network enabled for install step only) and verify clean imports (`StateGraph`, `InMemorySaver`, `interrupt`, `Command`, `get_stream_writer`, `ChatOpenAI`, `@tool`)
  - [x] Pin exact resolved versions in `backend/requirements.txt` and configure `pyproject.toml` `[tool.pytest.ini_options]` (`testpaths = ["backend/tests"]`) so standalone scripts are excluded from `pytest` discovery

- [x] Task: Update configuration & protocol `LlmProvider` parity cleanly (`Red` -> `Green`) `ca29870`
  - [x] Extend config/protocol unit tests in `backend/tests/test_protocol.py` (and `test_main.py` assertion coverage) verifying `LLM_PROVIDER=ollama|cloud|mock`, `CLOUD_API_BASE_URL`, `CLOUD_API_KEY`, and `CLOUD_MODEL` (while still rejecting invalid provider values)
  - [x] Update `backend/app/config.py` and `backend/.env.example`, and add `"mock"` to `LlmProvider` in `backend/app/schemas/protocol.py`, `src/types/protocol.ts`, and `shared/protocol.md` (zero edits to any React UI component or scenario)
  - [x] Verify existing tests + `npx --no-install tsc --noEmit` + `npm run build` pass

- [x] Task: Build dual/test-mode LLM adapter & deterministic site tools (`Red` -> `Green` in `backend/tests/test_agents.py`) `67d7471`
  - [x] Write failing unit tests covering: `get_chat_model` for `ollama` (normalized `/v1` `base_url`), `cloud` (configured URL/key + explicit missing-credential validation error), and `mock` (`with_structured_output` offline determinism); plus `query_exposed_personnel`, `invalidate_edges_near_tool`, and `compute_route_tool` recording measured `latency_ms` and zero PII
  - [x] Create `backend/app/agents/__init__.py`, `backend/app/agents/llm.py`, and `backend/app/agents/tools.py` implementing the unified `ChatOpenAI` + `MockCrisisChatModel` adapter and `SITE_TELEMETRY_PROFILES` + instrumented `@tool` wrappers over Module 1's `.graphml` solver
  - [x] Refactor helpers to conform cleanly to `conductor/code_styleguides/python.md` and verify offline `pytest` green

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: 67d7471]

---

## Phase 2: 5-Node LangGraph 1.x `StateGraph` & True `HITL-409` Checkpointing Engine (TDD)

- [x] Task: Write failing LangGraph state-machine & interrupt tests in `backend/tests/test_agents.py` (`Red`) `69ca17c`
  - [x] Add offline tests proving triggering an incident runs `perception` -> `risk_analyst` -> `route_navigator` (using real `.graphml` tools) and strictly **halts** at `hitl_gate` (`__interrupt__` present, `status == "AWAITING_APPROVAL"`, zero dispatch/resolution events emitted)
  - [x] Add tests proving resuming via `Command(resume={"decision": "reject_replan", "commander_note": ...})` increments `replan_count`, loops back through `route_navigator`, computes a revised route, and pauses again at `hitl_gate` (and stops cleanly on `replan_count >= 5`)
  - [x] Add tests proving resuming via `Command(resume={"decision": "approve", ...})` executes `dispatcher_and_audit` once (no duplicate dispatch) and produces `DISPATCH_CONFIRMED` + `INCIDENT_RESOLVED` with measured non-zero latencies and exact `tool_calls_count`
  - [x] Add test proving Teesta Dam (`flood-response`) corridor blockage produces `mode == "aerial"` and `ground_reachable is False` inside the agent loop's `ROUTE_COMPUTED` & `HITL_REQUIRED` proposal

- [x] Task: Implement `backend/app/agents/graph.py` (`Green`) `69ca17c`
  - [x] Define `IncidentState` `TypedDict` with `Annotated[..., operator.add]` `tool_traces`, swappable `get_checkpointer()` returning `InMemorySaver`, and safe stream writer helper (`get_stream_writer`)
  - [x] Implement the 5 nodes (`perception_node`, `risk_analyst_node`, `route_navigator_node`, `hitl_gate_node`, `dispatcher_and_audit_node`) with zero side effects before `interrupt()` and strict `hitl_decision == "approve"` downstream guard
  - [x] Wire conditional post-interrupt routing (`approve` -> `dispatcher_and_audit`, `reject_replan` with loop bound -> `route_navigator`, exceeded limit -> `ERROR` + `END`)
  - [x] Run offline `pytest` and verify all Phase 2 tests pass cleanly

- [x] Task: Refactor graph nodes and structured prompts cleanly per `conductor/code_styleguides/python.md` `69ca17c`
  - [x] Confirm bounded summaries, redacted tool trace payloads, and clean type annotations; re-run `pytest`

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: 69ca17c]

---

## Phase 3: Incident Orchestration Service, REST/WebSocket Streaming, Ollama Smoke Script & Verification Gate (TDD)

- [x] Task: Write failing FastAPI REST + WebSocket orchestration tests in `backend/tests/test_agents.py` (`Red`) `0e51ab7`
  - [x] Add `TestClient` tests covering `POST /api/incidents`, `POST /api/incidents/{id}/trigger`, `GET /api/incidents/{id}`, and `POST /api/incidents/{id}/hitl` (`reject_replan` -> replan -> `approve`), verifying every emitted frame against `RISK_ENGINE_EVENT_ADAPTER` and checking `404`/`409` error handling
  - [x] Add full WebSocket streaming tests connecting to `WS /ws/incidents/{id}`, triggering via REST, observing live streamed `TELEMETRY_BREACH`, `AGENT_THOUGHT`, `TOOL_CALL`, `ROUTE_COMPUTED`, and `HITL_REQUIRED` frames, submitting `HITL_DECISION` directly over the WebSocket (`reject_replan` then `approve`), and verifying streamed `DISPATCH_CONFIRMED` + `INCIDENT_RESOLVED`

- [x] Task: Implement `backend/app/schemas/incidents.py`, `backend/app/agents/service.py`, `backend/app/routers/incidents.py`, and wire `backend/app/main.py` (`Green`) `0e51ab7`
  - [x] Define strict Pydantic v2 request/response models reusing Module 0/1 domain types
  - [x] Implement `ConnectionManager` & `IncidentOrchestrator` (per-incident `asyncio.Lock`, `astream(..., stream_mode=["updates", "custom"])`, `aget_state()` interrupt detection + `HITL_REQUIRED` construction, validated WS broadcast)
  - [x] Implement `/api/incidents` REST router and upgrade `WS /ws/incidents/{incident_id}` in `backend/app/main.py` while preserving backward-compatible echo validation for stateless test sockets

- [x] Task: Create standalone local Ollama CLI smoke script (`backend/scripts/test_live_ollama.py`) `0e51ab7`
  - [x] Implement non-pytest CLI script driving `dubai-metro-blue` through live Ollama (`ChatOpenAI` -> `trigger` -> `reject_replan` -> `approve` -> audit output) with clean error messaging if Ollama is stopped locally

- [x] Task: Final boundary audit & cross-stack verification gates `0e51ab7`
  - [x] Confirm zero edits to any existing React UI components or scenario files (`SimContext.tsx`, `GISMap.tsx`, `src/scenarios/*.ts`, etc.)
  - [x] Run full offline `backend\.venv\Scripts\python -m pytest -v` suite (`test_protocol.py`, `test_main.py`, `test_routing.py`, `test_agents.py`) and verify 0 failures
  - [x] Run `npx --no-install tsc --noEmit` and `npm run build` cleanly (`exit 0`) and verify zero background dev servers remain running

- [x] Task: Phase Verification & Checkpoint (Refer to workflow.md) [checkpoint: 0e51ab7]
