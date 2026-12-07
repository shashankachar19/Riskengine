# Track Specification: Module 2 — Multi-Agent LangGraph 1.x Engine, True HITL-409 Checkpointing & Live WebSocket Streaming

> **Track ID:** `module_2_langgraph_hitl_20261207`  
> **Track Type:** Feature / Multi-Agent Orchestration & Real-Time Streaming  
> **Branch:** `dubai-mvp`  
> **Verified Documentation Sources (Context7):** LangGraph Python (`/websites/langchain_oss_python_langgraph`, `/websites/reference_langchain_python_langgraph`), LangChain Python (`ChatOpenAI`, `with_structured_output`, `bind_tools` via `/websites/langchain_oss_python_langchain`, `/langchain-ai/docs`)

---

## 1. Overview & Purpose

Module 2 transforms RiskEngine's backend from a standalone routing API into a **stateful, multi-agent crisis orchestration engine** built on **LangGraph 1.x** (`StateGraph`).

Five specialized agents coordinate across real offline `.graphml` road topology tools (from Module 1), pause genuinely on the server via native LangGraph `interrupt()` (`Protocol HITL-409`), support iterative commander **reject-and-replan** cycles via `Command(resume=...)`, execute post-approval dispatch and measured audit closure downstream of the gate, and stream every protocol frame live over WebSockets validated against Module 0's `RISK_ENGINE_EVENT_ADAPTER`.

All automated `pytest` verification suites run **100% offline** using `LLM_PROVIDER=mock` paired with real `.graphml` routing solvers, while local RTX 4050 Ollama (`qwen2.5:7b-instruct` / compatible 7B–8B models) and cloud OpenAI-compatible endpoints share one unified `ChatOpenAI(base_url=...)` adapter toggled via `.env`.

---

## 2. Functional Requirements

### 2.1 Dependencies, Config & Unified LLM Adapter (`backend/app/agents/llm.py`)

1. **Dependencies (`backend/requirements.txt`):**
   - Install and pin `langgraph`, `langchain-core`, and `langchain-openai` inside `backend/.venv` (Python `3.14.7` Windows) and verify clean imports of `StateGraph`, `START`, `END`, `InMemorySaver`, `interrupt`, `Command`, `get_stream_writer`, `@tool`, and `ChatOpenAI`.
   - Add `pyproject.toml` `[tool.pytest.ini_options] testpaths = ["backend/tests"]` so standalone CLI scripts such as `backend/scripts/test_live_ollama.py` are never collected or executed during `pytest`.

2. **Settings & `.env` Switch (`backend/app/config.py`, `backend/.env.example`):**
   - Support `LLM_PROVIDER`: `Literal["ollama", "cloud", "mock"]` (default `"ollama"`).
   - Preserve `OLLAMA_BASE_URL` (default `"http://localhost:11434"`) and `OLLAMA_MODEL` (default `"qwen2.5:7b-instruct"`), automatically normalizing `base_url` to end with `/v1` when configuring `ChatOpenAI`.
   - Add/align `CLOUD_API_BASE_URL`, `CLOUD_API_KEY`, and `CLOUD_MODEL` (supporting backward-compatible `AliasChoices` for `CLOUD_LLM_API_KEY` and `CLOUD_LLM_MODEL` if set).
   - **Shared Protocol Union Alignment:** Extend `LlmProvider` to `"ollama" | "cloud" | "mock"` in `backend/app/schemas/protocol.py`, `src/types/protocol.ts`, and `shared/protocol.md` (strictly schema-only parity, zero edits to any React UI components) so `GET /api/health` and `SESSION_READY` serialize cleanly when `LLM_PROVIDER=mock`.

3. **Dual/Test-Mode Adapter (`backend/app/agents/llm.py`):**
   - Provide `get_chat_model(settings)` returning either:
     - `ChatOpenAI(model=..., base_url=..., api_key="ollama", temperature=0.0, timeout=60.0)` for `ollama`,
     - `ChatOpenAI(model=..., base_url=..., api_key=..., temperature=0.0, timeout=60.0)` for `cloud` (failing loudly with a clear configuration error if `CLOUD_API_KEY` or `CLOUD_MODEL` is missing), or
     - `MockCrisisChatModel` for `mock` implementing `.with_structured_output(schema)` (with sync `.invoke()` and async `.ainvoke()`) returning deterministic, site-aware Pydantic structured assessments (`PerceptionAssessment`, `RiskAssessment`, `RoutePlanRationale`, `AuditSummary`) with zero network activity.
   - Support structured agent reasoning via `.with_structured_output(PydanticSchema)` with safe parser-fallback handling for local 7B/8B Ollama models (falling back cleanly to JSON-mode/function-calling parsing if native `json_schema` strict mode is unsupported), while always enforcing tool arguments and HITL authorization deterministically in Python code rather than relying on prompt text alone.

### 2.2 Deterministic Site Telemetry & Tool Layer (`backend/app/agents/tools.py`)

1. **Canonical Site Telemetry & Responder Profiles (`SITE_TELEMETRY_PROFILES`):**
   - Define deterministic sensor baselines, units, thresholds (`elevated`, `critical`, `extreme` bands), active hazard sector IDs, anonymized personnel exposure counts (zero PII), primary/backup unit IDs & labels, and compliance authorities for all 4 sites (`mine-crisis`, `flood-response`, `metro-collapse`, `dubai-metro-blue`), matching `src/scenarios/*.ts` (`17` workers in `mine-crisis` `S4`, `24` in `flood-response` `S4`, `19` in `metro-collapse` `S4`, `14` in `dubai-metro-blue` `S4`; plus `flood-response` default blockage radius calibrated to sever the Chungthang bridge bottleneck when triggered unless narrower radius is specified).

2. **Instrumented Tool Wrappers (LangChain `@tool` + Direct Runners):**
   - Wrap Module 1 solver functions and personnel exposure lookup cleanly, measuring exact execution latency via `time.perf_counter()` in milliseconds (`latency_ms`) and producing bounded, redacted summaries matching `ToolCallEvent`:
     - `query_exposed_personnel(site_id: str, hazard_zone: str = "S4") -> ExposedPersonnelReport` — returns anonymized exposed crew count, sector label, compliance authority, and zero worker PII (names/IDs never enter tool outputs or LLM prompts).
     - `invalidate_edges_near_tool(site_id: str, lng: float, lat: float, radius_m: float = 75.0)` — invokes real Module 1 `invalidate_edges_near` against the offline `.graphml` graph.
     - `compute_route_tool(site_id: str, origin: GeoJsonLngLat, destination: GeoJsonLngLat, blocked_points: list[dict], allow_aerial_fallback: bool = True)` — invokes real Module 1 `compute_route` against the offline `.graphml` graph.

### 2.3 5-Node LangGraph 1.x `StateGraph` (`backend/app/agents/graph.py`)

1. **State Schema (`IncidentState` `TypedDict`):**
   - Tracks:
     - `incident_id: str`, `site_id: str`
     - `origin: GeoJsonLngLat`, `destination: GeoJsonLngLat`
     - `sensor_reading: dict[str, Any]` (`sensor_id`, `metric_name`, `reading_value`, `unit`, `sector_id`)
     - `blocked_points: list[dict[str, Any]]` (`{lng, lat, radius_m}`)
     - `exposed_crew_count: int`
     - `primary_route: dict[str, Any] | None` (serialized `ComputedRouteResult`)
     - `alternate_route: dict[str, Any] | None` (serialized `ComputedRouteResult`)
     - `proposal: dict[str, Any] | None` (`HITL-409` payload + `PrimaryVsAlternateDelta`)
     - `commander_note: str`
     - `replan_count: int` (loop guard capped at `< 5` replan cycles)
     - `hitl_decision: Literal["approve", "reject_replan"] | None`
     - `status: Literal["OPERATIONAL", "AWAITING_APPROVAL", "REPLANNING", "RESOLVED", "FAILED"]`
     - `started_at: float` (`time.perf_counter()` timestamp at breach ingestion)
     - `replan_started_at: float` (`time.perf_counter()` timestamp at route calculation / latest rejection)
     - `tool_traces: Annotated[list[dict[str, Any]], operator.add]` (concatenated redacted tool records)
     - `audit_id: str | None`, `resolution: dict[str, Any] | None`

2. **Checkpointer Factory (`get_checkpointer()`):**
   - Returns an `InMemorySaver` instance in Module 2 (plus `reset_checkpointer()` helper for clean unit tests), decoupled behind `get_checkpointer()` so Module 3 swaps in `PostgresSaver` without modifying `build_incident_graph()`.

3. **Five-Node Topology & Control Flow:**
   - Edges: `START -> perception -> risk_analyst -> route_navigator -> hitl_gate`, conditional edge out of `hitl_gate`, and `dispatcher_and_audit -> END`.
   - **Node 1 — `perception_node` (`Perception`):** Validates incoming `sensor_reading` against site threshold bounds, classifies severity (`elevated` | `critical` | `extreme`), generates concise summary via `llm.py` structured output, initializes `started_at`, and streams `TELEMETRY_BREACH` + `AGENT_THOUGHT`.
   - **Node 2 — `risk_analyst_node` (`RiskAnalyst`):** Invokes instrumented `query_exposed_personnel`, evaluates exposure vs manual response time via `llm.py`, records `tool_traces` entry, and streams `TOOL_CALL` + `AGENT_THOUGHT`.
   - **Node 3 — `route_navigator_node` (`RouteNavigator`):** Applies `blocked_points` plus deterministic commander replan constraints from `commander_note` (e.g., if `commander_note` requests aerial/helicopter extraction -> forces aerial vector evaluation; if `commander_note` specifies explicit coordinates or `"avoid"`/`"widen"`/`"alt"` revision -> appends/expands corridor exclusion around alternate route midpoints or specified sector so the solver computes a distinct alternate vector), executes Module 1 `invalidate_edges_near_tool` + `compute_route_tool`, computes `PrimaryVsAlternateDelta`, constructs the `HITL-409` proposal payload, sets `status="AWAITING_APPROVAL"`, and streams `TOOL_CALL`(s), `AGENT_THOUGHT`, and `ROUTE_COMPUTED`.
   - **Node 4 — `hitl_gate_node` (`Protocol HITL-409`):**
     - Immediately calls native `decision_payload = interrupt(proposal_payload)` keyed on `config = {"configurable": {"thread_id": incident_id}}` **before any state mutation or outbound events** so checkpoint replay on resume causes zero duplicate broadcasts or side effects.
     - On resume with `Command(resume={"decision": ..., "commander_note": ...})`, validates the payload against `"approve" | "reject_replan"`, emits `HITL_DECISION` + `AGENT_THOUGHT`, records `hitl_decision` and `commander_note`, and when `decision == "reject_replan"` increments `replan_count` and sets `replan_started_at = time.perf_counter()`.
     - **Conditional Edge (`_route_after_hitl`):**
       - If `hitl_decision == "approve"` -> `"dispatcher_and_audit"`.
       - If `hitl_decision == "reject_replan"` and `replan_count <= 5` (up to 5 replan attempts allowed) -> `"route_navigator"` (loops back cleanly, recomputes route, pauses at `hitl_gate` again).
       - If replan limit (`> 5`) is reached -> emits bounded `ERROR` frame (`code="MAX_REPLAN_LIMIT"`) and routes to `END` without autonomous dispatch.
   - **Node 5 — `dispatcher_and_audit_node` (`FleetDispatcher` + `AuditSafety`):**
     - Exists strictly downstream of `hitl_gate` and verifies `hitl_decision == "approve"` before dispatching.
     - Computes server-measured `response_time_s = time.perf_counter() - started_at`, `replan_latency_s = time.perf_counter() - replan_started_at`, `tool_calls_count = len(tool_traces)`, and `audit_id`.
     - Streams `AGENT_THOUGHT` (`FleetDispatcher`), `DISPATCH_CONFIRMED`, `AGENT_THOUGHT` (`AuditSafety`), and `INCIDENT_RESOLVED`, updating `status="RESOLVED"` and `resolution`.

4. **Real-Time Event Emission Inside Nodes:**
   - Nodes emit canonical protocol event dicts via LangGraph's `get_stream_writer()` (safely guarded via a no-op helper when invoked directly without streaming), consumed asynchronously using `graph.astream(..., config=config, stream_mode=["updates", "custom"])`.
   - When the stream pauses with an `__interrupt__` update (confirmed via `(await graph.aget_state(config)).interrupts`), the orchestrator constructs and emits `HitlRequiredEvent` (`protocol_code="HITL-409"`), ensuring exactly one `HITL_REQUIRED` broadcast per interrupt pause.

### 2.4 Incident Orchestration API & WebSocket Streaming (`backend/app/routers/incidents.py`, `backend/app/main.py`)

1. **Incident Registry, Concurrency Lock & `ConnectionManager` (`backend/app/agents/service.py`):**
   - Stores active incident metadata, computed initial baseline `primary_route`, accumulated validated protocol events (`events: list[dict]`), per-incident `asyncio.Lock` (preventing concurrent trigger/resume races on the same `thread_id`), and active WebSocket client sets keyed by `incident_id`.
   - Every emitted frame is validated through `RISK_ENGINE_EVENT_ADAPTER.validate_python(...)` before recording and broadcasting to connected sockets.

2. **REST Endpoints (mounted under `/api/incidents` in `backend/app/main.py`):**
   - `POST /api/incidents`: Validates `site_id` against `SITE_CONFIGS` (`404` on unknown site), computes baseline `primary_route` via Module 1 solver, initializes state (`status="OPERATIONAL"`), and returns `201 Created` with `incident_id`, `site_id`, `status`, and `primary_route`.
   - `POST /api/incidents/{incident_id}/trigger`: Accepts sensor breach parameters and optional `blocked_points` (falling back cleanly to `SITE_TELEMETRY_PROFILES[site_id]` + `default_hazard_point` if omitted), runs the LangGraph workflow via `astream` until `HITL-409` `interrupt()`, broadcasts all generated events over WebSocket, and returns paused state (`status="AWAITING_APPROVAL"`, `proposal`, routes, traces, emitted events). Returns `404` for unknown incident, `409` if already awaiting approval or resolved.
   - `POST /api/incidents/{incident_id}/hitl`: Accepts `HitlDecisionRequest { decision, commander_note }`, verifies `incident_id` exists (`404`) and is currently paused at `HITL-409` (`409` otherwise), resumes execution via `Command(resume=...)` on `thread_id=incident_id`, broadcasts resulting events over WebSocket, and returns updated state (`AWAITING_APPROVAL` if `reject_replan`, `RESOLVED` if `approve`).
   - `GET /api/incidents/{incident_id}`: Returns full `IncidentStateResponse` (`incident_id`, `site_id`, `status`, `primary_route`, `alternate_route`, `proposal`, `commander_note`, `replan_count`, `tool_traces`, `events`, `resolution`).

3. **Upgraded WebSocket (`WS /ws/incidents/{incident_id}`):**
   - Registers client in `ConnectionManager` on accept (`finally: disconnect`), emits `SESSION_READY` (setting `scenario_id` to the incident's `site_id` if created, else `"default"`), and receives live broadcast frames triggered via REST endpoints.
   - Parses incoming JSON frames and validates with `RISK_ENGINE_EVENT_ADAPTER`:
     - If an inbound valid `HITL_DECISION` arrives for an `incident_id` currently paused at `HITL-409`, invokes the exact shared `submit_hitl_decision(...)` coroutine used by `POST /api/incidents/{incident_id}/hitl`, streaming all subsequent LangGraph events to every socket connected to `incident_id`.
     - If an incident exists but is **not** awaiting HITL approval when a decision arrives, emits a recoverable `ERROR` (`code="HITL_NOT_PENDING"`).
     - Preserves backward-compatible validated echo behavior for stateless WebSocket frames when no server-side incident thread exists (keeping Module 0 WebSocket contract tests passing cleanly).

### 2.5 Standalone Live Ollama Smoke Test (`backend/scripts/test_live_ollama.py`)

- Provide an executable CLI script (`python -m backend.scripts.test_live_ollama --site dubai-metro-blue`) exercising live Ollama (`LLM_PROVIDER=ollama` + `ChatOpenAI`) end-to-end across trigger -> `interrupt()` pause -> `reject_replan` -> `approve` -> `INCIDENT_RESOLVED`, printing latency metrics and tool traces without participating in `pytest`.

---

## 3. Acceptance Criteria

1. `langgraph`, `langchain-core`, and `langchain-openai` are installed inside `backend/.venv` (Python `3.14.7`) and pinned in `backend/requirements.txt`.
2. `backend/app/config.py` and `backend/.env.example` expose `LLM_PROVIDER=ollama|cloud|mock`, `CLOUD_API_BASE_URL`, `CLOUD_API_KEY`, and `CLOUD_MODEL`; all tests execute 100% offline with `LLM_PROVIDER=mock` + real `.graphml` routing.
3. Automated offline `pytest` suite (`backend/tests/test_agents.py`, alongside existing `test_protocol.py`, `test_main.py`, `test_routing.py`) passes with 0 failures and proves:
   - Triggering an incident executes real Module 1 routing tools and **strictly halts** at `HITL-409` (`status == "AWAITING_APPROVAL"`, zero `DISPATCH_CONFIRMED` / `INCIDENT_RESOLVED` events emitted).
   - Submitting `reject_replan` with a `commander_note` loops back to `route_navigator_node`, recomputes a revised route (`replan_count >= 1`), and suspends again at `HITL-409`.
   - Submitting `approve` advances into `dispatcher_and_audit_node` and emits valid `DISPATCH_CONFIRMED` + `INCIDENT_RESOLVED` events with non-zero measured latencies and exact `tool_calls_count`.
   - Blocking the Teesta corridor (`flood-response`) triggers the real `mode="aerial"` (`ground_reachable=False`) fallback proposal through the agent graph.
   - FastAPI `TestClient` REST (`POST /api/incidents`, `/trigger`, `/hitl`, `GET /api/incidents/{id}`) and `WS /ws/incidents/{id}` end-to-end tests validate every streamed event against `RISK_ENGINE_EVENT_ADAPTER` (both HTTP and WebSocket HITL resume paths).
4. Zero existing React UI components (`SimContext.tsx`, `GISMap.tsx`, `src/scenarios/*.ts`, etc.) are modified; `npx --no-install tsc --noEmit` and `npm run build` exit `0`; zero background dev servers remain running.

---

## 4. Out of Scope for Module 2

- PostgreSQL `PostgresSaver` durability, Alembic migrations, JWT RBAC, and FastAPI PII redaction HTTP middleware (`Module 3`).
- Frontend UI refactoring in `SimContext.tsx`, `GISMap.tsx`, `CommandLog.tsx`, `ApprovalModal.tsx`, or `ImpactReportModal.tsx` (`Modules 4–5`).
- Automated `RiskBench` evaluation suite and containerized deployment verification (`Module 6`).
