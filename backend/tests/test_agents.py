"""Offline tests for LLM adapter, deterministic tools, LangGraph HITL-409, and API streaming."""

from __future__ import annotations

import asyncio

from langchain_openai import ChatOpenAI
import pytest

from backend.app.agents.llm import (
    LlmConfigurationError,
    MockCrisisChatModel,
    PerceptionAssessment,
    RiskAssessment,
    get_chat_model,
    invoke_structured_assessment,
    parse_structured_model_output,
)
from backend.app.agents.tools import (
    ALL_AGENT_TOOLS,
    SITE_TELEMETRY_PROFILES,
    run_compute_route,
    run_invalidate_edges_near,
    run_query_exposed_personnel,
)
from backend.app.config import Settings
from backend.app.routing.sites import SITE_CONFIGS
from backend.app.routing.solver import BlockedPoint, UnknownSiteError
from backend.app.schemas.protocol import RISK_ENGINE_EVENT_ADAPTER


def test_llm_adapter_supports_ollama_cloud_and_mock() -> None:
    """Verify single ChatOpenAI adapter handles ollama/cloud and offline mock mode."""
    ollama_cfg = Settings(
        _env_file=None,
        llm_provider="ollama",
        ollama_base_url="http://localhost:11434",
        ollama_model="qwen2.5:7b-instruct",
    )
    ollama_llm = get_chat_model(ollama_cfg)
    assert isinstance(ollama_llm, ChatOpenAI)
    assert str(ollama_llm.openai_api_base).rstrip("/") == "http://localhost:11434/v1"
    assert ollama_llm.model_name == "qwen2.5:7b-instruct"

    bad_cloud = Settings(_env_file=None, llm_provider="cloud", cloud_api_key="", cloud_model="")
    with pytest.raises(LlmConfigurationError):
        get_chat_model(bad_cloud)

    cloud_cfg = Settings(
        _env_file=None,
        llm_provider="cloud",
        cloud_api_base_url="https://api.example.com/v1",
        cloud_api_key="sk-cloud-test",
        cloud_model="gpt-4o-mini",
    )
    cloud_llm = get_chat_model(cloud_cfg)
    assert isinstance(cloud_llm, ChatOpenAI)
    assert str(cloud_llm.openai_api_base).rstrip("/") == "https://api.example.com/v1"
    assert cloud_llm.model_name == "gpt-4o-mini"

    mock_cfg = Settings(_env_file=None, llm_provider="mock")
    mock_llm = get_chat_model(mock_cfg)
    assert isinstance(mock_llm, MockCrisisChatModel)

    parsed_sync = mock_llm.with_structured_output(PerceptionAssessment).invoke(
        "site=dubai-metro-blue sensor=PIEZO-DUBAI-07 reading=16.2 threshold=12.0 severity=critical"
    )
    assert isinstance(parsed_sync, PerceptionAssessment)
    assert parsed_sync.severity == "critical"

    parsed_async = asyncio.run(
        invoke_structured_assessment(
            settings=mock_cfg,
            schema=RiskAssessment,
            system_prompt="Analyze operational hazard exposure.",
            user_prompt="site=dubai-metro-blue exposed_crew=14 severity=critical",
        )
    )
    assert isinstance(parsed_async, RiskAssessment)
    assert len(parsed_async.summary) > 10


def test_ollama_json_extraction_fallback_handles_markdown_fences() -> None:
    """Verify tolerant JSON parser extracts Pydantic models from fenced 7B outputs."""
    fenced_payload = (
        "Here is the JSON analysis:\n```json\n"
        '{"severity": "extreme", "summary": "Surge crest exceeded 4800 m3/s.", '
        '"recommended_action": "Initiate Sector S4 evacuation protocol."}\n```'
    )
    result = parse_structured_model_output(fenced_payload, PerceptionAssessment)
    assert isinstance(result, PerceptionAssessment)
    assert result.severity == "extreme"
    assert "4800" in result.summary


@pytest.mark.parametrize("site_id", list(SITE_CONFIGS.keys()))
def test_tools_query_exposed_personnel_returns_anonymized_counts_and_latency(
    site_id: str,
) -> None:
    """Verify personnel lookup records positive latency_ms with zero raw PII."""
    report, trace = run_query_exposed_personnel(site_id=site_id, hazard_zone="S4")
    profile = SITE_TELEMETRY_PROFILES[site_id]

    assert report["site_id"] == site_id
    assert report["sector_id"] == "S4"
    assert report["exposed_crew_count"] == profile.sector_crew["S4"]
    assert report["exposed_crew_count"] > 0
    assert "names" not in report
    assert "badge_ids" not in report
    assert trace.tool_name == "query_exposed_personnel"
    assert trace.latency_ms >= 0.0001
    assert len(ALL_AGENT_TOOLS) == 8

    with pytest.raises(UnknownSiteError):
        run_query_exposed_personnel(site_id="unknown-site", hazard_zone="S4")


def test_tools_invalidate_and_compute_route_execute_offline_on_real_graphs() -> None:
    """Verify geospatial tools run cleanly offline against loaded .graphml graphs."""
    dubai = SITE_CONFIGS["dubai-metro-blue"]
    invalidation, inv_trace = run_invalidate_edges_near(
        site_id="dubai-metro-blue",
        lng=dubai.default_hazard_point[0],
        lat=dubai.default_hazard_point[1],
        radius_m=150.0,
    )
    assert invalidation.invalidated_edges_count >= 1
    assert inv_trace.tool_name == "invalidate_edges_near"
    assert inv_trace.latency_ms >= 0.0001

    route, route_trace = run_compute_route(
        site_id="dubai-metro-blue",
        origin=dubai.default_origin,
        destination=dubai.default_destination,
        blocked_points=[
            BlockedPoint(
                lng=dubai.default_hazard_point[0],
                lat=dubai.default_hazard_point[1],
                radius_m=150.0,
            )
        ],
        allow_aerial_fallback=True,
    )
    assert route.mode == "ground"
    assert route.ground_reachable is True
    assert route.distance_km > 0.0
    assert route.eta_seconds > 0.0
    assert route_trace.tool_name == "compute_route"
    assert route_trace.latency_ms >= 0.0001


async def _drive_graph_stream(
    graph: object,
    graph_input: object,
    thread_id: str,
) -> tuple[list[dict], list[object]]:
    """Collect custom streamed protocol events and LangGraph interrupts."""
    config = {"configurable": {"thread_id": thread_id}}
    custom_events: list[dict] = []
    stream_interrupts: list[object] = []

    async for mode, chunk in graph.astream(  # type: ignore[attr-defined]
        graph_input,
        config=config,
        stream_mode=["updates", "custom"],
    ):
        if mode == "custom" and isinstance(chunk, dict):
            RISK_ENGINE_EVENT_ADAPTER.validate_python(chunk)
            custom_events.append(chunk)
        elif mode == "updates" and isinstance(chunk, dict) and "__interrupt__" in chunk:
            stream_interrupts.extend(chunk["__interrupt__"])

    return custom_events, stream_interrupts


def test_langgraph_halts_at_hitl_replan_loop_and_approves_downstream(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Prove 5-node workflow pauses at HITL-409, replans on reject, and resolves on approve."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")

    from langgraph.types import Command

    from backend.app.agents.graph import (
        build_incident_graph,
        build_initial_incident_state,
        get_checkpointer,
        reset_checkpointer,
    )

    reset_checkpointer()
    checkpointer = get_checkpointer()
    graph = build_incident_graph(checkpointer=checkpointer)

    dubai = SITE_CONFIGS["dubai-metro-blue"]
    baseline, _ = run_compute_route(
        site_id="dubai-metro-blue",
        origin=dubai.default_origin,
        destination=dubai.default_destination,
        blocked_points=[],
        allow_aerial_fallback=True,
    )
    mid_lng, mid_lat = baseline.coordinates[len(baseline.coordinates) // 2]

    async def _run_scenario() -> None:
        thread_id = "inc-langgraph-dubai-01"
        initial_state = build_initial_incident_state(
            incident_id=thread_id,
            site_id="dubai-metro-blue",
            origin=dubai.default_origin,
            destination=dubai.default_destination,
            sensor_reading={
                "sensor_id": "PIEZO-DUBAI-07",
                "metric_name": "hydrostatic_pressure",
                "reading_value": 16.8,
                "unit": "bar",
                "sector_id": "S4",
            },
            blocked_points=[{"lng": mid_lng, "lat": mid_lat, "radius_m": 120.0}],
            primary_route=baseline,
        )

        # 1. Trigger workflow -> strictly halts at HITL-409 with zero dispatches.
        events_1, interrupts_1 = await _drive_graph_stream(
            graph, initial_state, thread_id
        )
        assert len(interrupts_1) == 1
        event_types_1 = [ev["type"] for ev in events_1]
        assert "TELEMETRY_BREACH" in event_types_1
        assert "AGENT_THOUGHT" in event_types_1
        assert "TOOL_CALL" in event_types_1
        assert "ROUTE_COMPUTED" in event_types_1
        assert "DISPATCH_CONFIRMED" not in event_types_1
        assert "INCIDENT_RESOLVED" not in event_types_1

        paused_snapshot = await graph.aget_state(
            {"configurable": {"thread_id": thread_id}}
        )
        assert paused_snapshot.interrupts
        assert paused_snapshot.values["status"] == "AWAITING_APPROVAL"
        assert paused_snapshot.values["replan_count"] == 0
        initial_alt_coords = list(paused_snapshot.values["alternate_route"]["coordinates"])
        initial_trace_count = len(paused_snapshot.values["tool_traces"])
        assert initial_trace_count >= 3

        # 2. Commander rejects -> loops back to route_navigator and pauses at HITL-409 again.
        events_2, interrupts_2 = await _drive_graph_stream(
            graph,
            Command(
                resume={
                    "decision": "reject_replan",
                    "commander_note": (
                        "Avoid alternate midpoint overpass and widen blockage exclusion."
                    ),
                }
            ),
            thread_id,
        )
        assert len(interrupts_2) == 1
        event_types_2 = [ev["type"] for ev in events_2]
        assert "HITL_DECISION" in event_types_2
        assert "ROUTE_COMPUTED" in event_types_2
        assert "DISPATCH_CONFIRMED" not in event_types_2
        assert "INCIDENT_RESOLVED" not in event_types_2

        replanned_snapshot = await graph.aget_state(
            {"configurable": {"thread_id": thread_id}}
        )
        assert replanned_snapshot.interrupts
        assert replanned_snapshot.values["replan_count"] == 1
        assert replanned_snapshot.values["status"] == "AWAITING_APPROVAL"
        assert len(replanned_snapshot.values["tool_traces"]) > initial_trace_count
        revised_alt_coords = list(
            replanned_snapshot.values["alternate_route"]["coordinates"]
        )
        assert revised_alt_coords != initial_alt_coords

        # 3. Commander approves -> advances to dispatcher_and_audit once.
        events_3, interrupts_3 = await _drive_graph_stream(
            graph,
            Command(
                resume={
                    "decision": "approve",
                    "commander_note": "Bypass verified clear; authorize DCD unit.",
                }
            ),
            thread_id,
        )
        assert interrupts_3 == []
        event_types_3 = [ev["type"] for ev in events_3]
        assert "HITL_DECISION" in event_types_3
        assert event_types_3.count("DISPATCH_CONFIRMED") == 1
        assert event_types_3.count("INCIDENT_RESOLVED") == 1

        resolved_event = next(
            ev for ev in events_3 if ev["type"] == "INCIDENT_RESOLVED"
        )
        assert resolved_event["response_time_s"] > 0.0
        assert resolved_event["replan_latency_s"] > 0.0

        final_snapshot = await graph.aget_state(
            {"configurable": {"thread_id": thread_id}}
        )
        assert not final_snapshot.interrupts
        assert final_snapshot.values["status"] == "RESOLVED"
        assert (
            resolved_event["tool_calls_count"]
            == len(final_snapshot.values["tool_traces"])
        )

    asyncio.run(_run_scenario())


def test_langgraph_teesta_corridor_blockage_triggers_real_aerial_proposal(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Prove blocking flood-response bridge corridor triggers aerial HITL-409 plan."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")

    from backend.app.agents.graph import (
        build_incident_graph,
        build_initial_incident_state,
        reset_checkpointer,
    )

    reset_checkpointer()
    graph = build_incident_graph()

    flood = SITE_CONFIGS["flood-response"]
    baseline, _ = run_compute_route(
        site_id="flood-response",
        origin=flood.default_origin,
        destination=flood.default_destination,
        blocked_points=[],
        allow_aerial_fallback=True,
    )
    mid_lng, mid_lat = baseline.coordinates[len(baseline.coordinates) // 2]

    async def _run_aerial() -> None:
        thread_id = "inc-langgraph-flood-01"
        state = build_initial_incident_state(
            incident_id=thread_id,
            site_id="flood-response",
            origin=flood.default_origin,
            destination=flood.default_destination,
            sensor_reading={
                "sensor_id": "RADAR-GAUGE-09",
                "metric_name": "river_discharge",
                "reading_value": 4820.0,
                "unit": "m3/s",
                "sector_id": "S4",
            },
            blocked_points=[{"lng": mid_lng, "lat": mid_lat, "radius_m": 500.0}],
            primary_route=baseline,
        )

        events, interrupts = await _drive_graph_stream(graph, state, thread_id)
        assert len(interrupts) == 1
        route_events = [ev for ev in events if ev["type"] == "ROUTE_COMPUTED"]
        assert len(route_events) == 1
        assert route_events[0]["mode"] == "aerial"
        assert route_events[0]["blocked_edges_count"] >= 1

        snapshot = await graph.aget_state({"configurable": {"thread_id": thread_id}})
        assert snapshot.values["alternate_route"]["mode"] == "aerial"
        assert snapshot.values["alternate_route"]["ground_reachable"] is False

    asyncio.run(_run_aerial())


def test_langgraph_enforces_max_five_replan_cycles(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Prove repeated reject_replan loops stop cleanly after replan_count limit."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")

    from langgraph.types import Command

    from backend.app.agents.graph import (
        build_incident_graph,
        build_initial_incident_state,
        reset_checkpointer,
    )

    reset_checkpointer()
    graph = build_incident_graph()
    mine = SITE_CONFIGS["mine-crisis"]
    baseline, _ = run_compute_route(
        site_id="mine-crisis",
        origin=mine.default_origin,
        destination=mine.default_destination,
        blocked_points=[],
    )

    async def _run_limit() -> None:
        thread_id = "inc-langgraph-limit-01"
        state = build_initial_incident_state(
            incident_id=thread_id,
            site_id="mine-crisis",
            origin=mine.default_origin,
            destination=mine.default_destination,
            sensor_reading=None,
            blocked_points=[
                {
                    "lng": mine.default_hazard_point[0],
                    "lat": mine.default_hazard_point[1],
                    "radius_m": 75.0,
                }
            ],
            primary_route=baseline,
        )
        await _drive_graph_stream(graph, state, thread_id)

        for cycle in range(5):
            _events, interrupts = await _drive_graph_stream(
                graph,
                Command(
                    resume={
                        "decision": "reject_replan",
                        "commander_note": f"Replan cycle {cycle + 1}",
                    }
                ),
                thread_id,
            )
            assert len(interrupts) == 1

        final_events, final_interrupts = await _drive_graph_stream(
            graph,
            Command(
                resume={
                    "decision": "reject_replan",
                    "commander_note": "Sixth alternate corridor replan exceeds cap",
                }
            ),
            thread_id,
        )
        assert final_interrupts == []
        error_events = [ev for ev in final_events if ev["type"] == "ERROR"]
        assert len(error_events) == 1
        assert error_events[0]["code"] == "MAX_REPLAN_LIMIT"
        assert all(ev["type"] != "DISPATCH_CONFIRMED" for ev in final_events)

    asyncio.run(_run_limit())


def _receive_until_type(websocket: object, target_type: str) -> list[dict]:
    """Read validated protocol events from TestClient WS until target_type."""
    collected: list[dict] = []
    for _ in range(32):
        raw = websocket.receive_json()  # type: ignore[attr-defined]
        RISK_ENGINE_EVENT_ADAPTER.validate_python(raw)
        collected.append(raw)
        if raw["type"] == target_type:
            return collected
    raise AssertionError(f"Did not receive {target_type} within 32 WS frames.")


def test_api_incidents_rest_hitl_lifecycle_and_errors(
    tmp_path: object,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify REST /api/incidents lifecycle, HITL-409 reject/approve, and 404/409."""
    from pathlib import Path

    db_url = f"sqlite:///{(Path(str(tmp_path)) / 'rest_agents.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("LLM_PROVIDER", "mock")

    from fastapi.testclient import TestClient

    from backend.app.agents.service import reset_incident_orchestrator
    from backend.app.db.session import reset_db_engine
    from backend.app.main import create_app

    reset_db_engine()
    reset_incident_orchestrator()
    app = create_app()

    with TestClient(app) as client:
        tok_resp = client.post(
            "/api/auth/demo-token",
            json={
                "role": "COMMANDER",
                "tenant_id": "tenant-agents-rest",
                "username": "cmd-rest",
            },
        )
        assert tok_resp.status_code == 200
        headers = {"Authorization": f"Bearer {tok_resp.json()['access_token']}"}

        # Unknown site -> 404
        bad_site = client.post(
            "/api/incidents",
            json={"site_id": "missing-site"},
            headers=headers,
        )
        assert bad_site.status_code == 404

        # Initialize Dubai Metro incident
        created = client.post(
            "/api/incidents",
            json={"site_id": "dubai-metro-blue", "incident_id": "inc-rest-01"},
            headers=headers,
        )
        assert created.status_code == 201
        created_data = created.json()
        assert created_data["incident_id"] == "inc-rest-01"
        assert created_data["status"] == "OPERATIONAL"
        assert created_data["primary_route"]["mode"] == "ground"

        # HITL before trigger -> 409 Conflict
        premature_hitl = client.post(
            "/api/incidents/inc-rest-01/hitl",
            json={"decision": "approve", "commander_note": "Too early"},
            headers=headers,
        )
        assert premature_hitl.status_code == 409

        # Trigger workflow with primary midpoint blockage -> pauses at HITL-409
        mid_coords = created_data["primary_route"]["coordinates"]
        mid_lng, mid_lat = mid_coords[len(mid_coords) // 2]
        triggered = client.post(
            "/api/incidents/inc-rest-01/trigger",
            json={
                "blocked_points": [
                    {"lng": mid_lng, "lat": mid_lat, "radius_m": 120.0}
                ]
            },
            headers=headers,
        )
        assert triggered.status_code == 200
        trig_data = triggered.json()
        assert trig_data["status"] == "AWAITING_APPROVAL"
        assert trig_data["proposal"]["protocol_code"] == "HITL-409"
        trig_types = [ev["type"] for ev in trig_data["events"]]
        assert trig_types.count("HITL_REQUIRED") == 1
        assert "DISPATCH_CONFIRMED" not in trig_types

        # GET /api/incidents/{id} reflects paused state
        fetched = client.get("/api/incidents/inc-rest-01", headers=headers)
        assert fetched.status_code == 200
        assert fetched.json()["status"] == "AWAITING_APPROVAL"

        # Reject & replan -> returns AWAITING_APPROVAL cleanly without duplicate HITL bugs
        rejected = client.post(
            "/api/incidents/inc-rest-01/hitl",
            json={
                "decision": "reject_replan",
                "commander_note": "Avoid alternate midpoint; widen perimeter.",
            },
            headers=headers,
        )
        assert rejected.status_code == 200
        rej_data = rejected.json()
        assert rej_data["status"] == "AWAITING_APPROVAL"
        assert rej_data["replan_count"] == 1
        assert [ev["type"] for ev in rej_data["events"]].count("HITL_REQUIRED") == 2

        # Approve -> resolves with measured non-zero latencies and single dispatch
        approved = client.post(
            "/api/incidents/inc-rest-01/hitl",
            json={"decision": "approve", "commander_note": "Clear for dispatch."},
            headers=headers,
        )
        assert approved.status_code == 200
        app_data = approved.json()
        assert app_data["status"] == "RESOLVED"
        app_types = [ev["type"] for ev in app_data["events"]]
        assert app_types.count("DISPATCH_CONFIRMED") == 1
        assert app_types.count("INCIDENT_RESOLVED") == 1
        assert app_data["resolution"]["response_time_s"] > 0.0
        assert app_data["resolution"]["replan_latency_s"] > 0.0


def test_websocket_live_streaming_and_hitl_decision_over_socket(
    tmp_path: object,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify live WS streaming of agent events and WS HITL_DECISION resume."""
    from pathlib import Path

    db_url = f"sqlite:///{(Path(str(tmp_path)) / 'ws_agents.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("LLM_PROVIDER", "mock")

    from fastapi.testclient import TestClient

    from backend.app.agents.service import reset_incident_orchestrator
    from backend.app.db.session import reset_db_engine
    from backend.app.main import create_app

    reset_db_engine()
    reset_incident_orchestrator()
    app = create_app()

    with TestClient(app) as client:
        tok_resp = client.post(
            "/api/auth/demo-token",
            json={
                "role": "COMMANDER",
                "tenant_id": "tenant-agents-ws",
                "username": "cmd-ws",
            },
        )
        assert tok_resp.status_code == 200
        token = tok_resp.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        created = client.post(
            "/api/incidents",
            json={"site_id": "flood-response", "incident_id": "inc-ws-flood-01"},
            headers=headers,
        )
        assert created.status_code == 201
        primary_coords = created.json()["primary_route"]["coordinates"]
        mid_lng, mid_lat = primary_coords[len(primary_coords) // 2]

        with client.websocket_connect(
            f"/ws/incidents/inc-ws-flood-01?token={token}"
        ) as ws:
            handshake = ws.receive_json()
            RISK_ENGINE_EVENT_ADAPTER.validate_python(handshake)
            assert handshake["type"] == "SESSION_READY"
            assert handshake["scenario_id"] == "flood-response"

            # Trigger via REST while WS client listens
            trigger_resp = client.post(
                "/api/incidents/inc-ws-flood-01/trigger",
                json={
                    "blocked_points": [
                        {"lng": mid_lng, "lat": mid_lat, "radius_m": 500.0}
                    ]
                },
                headers=headers,
            )
            assert trigger_resp.status_code == 200

            stream_1 = _receive_until_type(ws, "HITL_REQUIRED")
            types_1 = [ev["type"] for ev in stream_1]
            assert "TELEMETRY_BREACH" in types_1
            assert "ROUTE_COMPUTED" in types_1
            assert "HITL_REQUIRED" in types_1
            assert "DISPATCH_CONFIRMED" not in types_1
            aerial_route_ev = next(
                ev for ev in stream_1 if ev["type"] == "ROUTE_COMPUTED"
            )
            assert aerial_route_ev["mode"] == "aerial"

            # Submit HITL_DECISION directly over WebSocket -> reject_replan then approve
            ws.send_json(
                {
                    "type": "HITL_DECISION",
                    "event_id": "evt-ws-hitl-reject",
                    "incident_id": "inc-ws-flood-01",
                    "timestamp": "2026-12-07T17:09:30Z",
                    "decision": "reject_replan",
                    "commander_note": "Verify high-ground aerial corridor clearance.",
                }
            )
            stream_rej = _receive_until_type(ws, "HITL_REQUIRED")
            rej_types = [ev["type"] for ev in stream_rej]
            assert "HITL_DECISION" in rej_types
            assert "ROUTE_COMPUTED" in rej_types
            assert rej_types.count("HITL_REQUIRED") == 1
            assert "DISPATCH_CONFIRMED" not in rej_types

            ws.send_json(
                {
                    "type": "HITL_DECISION",
                    "event_id": "evt-ws-hitl-approve",
                    "incident_id": "inc-ws-flood-01",
                    "timestamp": "2026-12-07T17:10:00Z",
                    "decision": "approve",
                    "commander_note": "Deploy Rescue Helicopter Air-1 via Sky-3.",
                }
            )
            stream_2 = _receive_until_type(ws, "INCIDENT_RESOLVED")
            types_2 = [ev["type"] for ev in stream_2]
            assert "HITL_DECISION" in types_2
            assert types_2.count("DISPATCH_CONFIRMED") == 1
            assert types_2.count("INCIDENT_RESOLVED") == 1
            assert "HITL_REQUIRED" not in types_2

            # Duplicate HITL decision after resolution returns recoverable ERROR
            ws.send_json(
                {
                    "type": "HITL_DECISION",
                    "event_id": "evt-ws-hitl-late",
                    "incident_id": "inc-ws-flood-01",
                    "timestamp": "2026-12-07T17:10:05Z",
                    "decision": "approve",
                    "commander_note": "Duplicate decision",
                }
            )
            late_err = ws.receive_json()
            RISK_ENGINE_EVENT_ADAPTER.validate_python(late_err)
            assert late_err["type"] == "ERROR"
            assert late_err["code"] == "HITL_NOT_PENDING"


def test_commander_constraints_parser_handles_natural_language_variants() -> None:
    """Verify deterministic & mock constraint parser handles negative aircraft directives."""
    from backend.app.agents.llm import extract_deterministic_constraints

    no_air = extract_deterministic_constraints(
        "we lack air crafts or helicopters, come up with a different plan"
    )
    assert no_air.allow_aerial is False
    assert no_air.force_aerial is False
    assert no_air.contingency_preference == "staging_extraction"

    avoid_bridge = extract_deterministic_constraints(
        "avoid northern bridge and use boat extraction team"
    )
    assert avoid_bridge.allow_aerial is False
    assert any("northern bridge" in kw for kw in avoid_bridge.avoid_keywords)

    force_heli = extract_deterministic_constraints(
        "force aerial helicopter hoist extraction immediately"
    )
    assert force_heli.allow_aerial is True
    assert force_heli.force_aerial is True


def test_reject_replan_no_helicopter_constraint_forces_staging_and_non_aerial_responder(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Rejecting Teesta aerial with no-helicopter note produces staging ground extraction."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")

    from langgraph.types import Command

    from backend.app.agents.graph import (
        build_incident_graph,
        build_initial_incident_state,
        reset_checkpointer,
    )

    reset_checkpointer()
    graph = build_incident_graph()
    flood = SITE_CONFIGS["flood-response"]
    baseline, _ = run_compute_route(
        site_id="flood-response",
        origin=flood.default_origin,
        destination=flood.default_destination,
        blocked_points=[],
    )
    mid_lng, mid_lat = baseline.coordinates[len(baseline.coordinates) // 2]

    async def _run_no_heli_replan() -> None:
        thread_id = "inc-teesta-no-heli-01"
        state = build_initial_incident_state(
            incident_id=thread_id,
            site_id="flood-response",
            origin=flood.default_origin,
            destination=flood.default_destination,
            blocked_points=[{"lng": mid_lng, "lat": mid_lat, "radius_m": 500.0}],
            primary_route=baseline,
        )

        # 1. Initial severing -> aerial fallback proposal
        _ev1, int1 = await _drive_graph_stream(graph, state, thread_id)
        assert len(int1) == 1
        snap1 = await graph.aget_state({"configurable": {"thread_id": thread_id}})
        assert snap1.values["alternate_route"]["mode"] == "aerial"
        assert "helicopter" in snap1.values["proposal"]["proposal_summary"].lower()

        # 2. Commander rejects: lacks helicopters -> must pivot to non-aerial staging
        ev2, int2 = await _drive_graph_stream(
            graph,
            Command(
                resume={
                    "decision": "reject_replan",
                    "commander_note": (
                        "we lack air crafts or helicopters, come up with a "
                        "different plan"
                    ),
                }
            ),
            thread_id,
        )
        assert len(int2) == 1
        snap2 = await graph.aget_state({"configurable": {"thread_id": thread_id}})
        alt2 = snap2.values["alternate_route"]
        prop2 = snap2.values["proposal"]
        assert alt2["mode"] == "ground"
        assert alt2["contingency_type"] == "staging_extraction"
        assert prop2["applied_constraints"]["allow_aerial"] is False
        assert "helicopter" not in prop2["proposal_summary"].lower()
        assert "air-1" not in prop2["proposal_summary"].lower()
        route_ev = next(e for e in ev2 if e["type"] == "ROUTE_COMPUTED")
        assert route_ev["mode"] == "ground"
        assert route_ev["contingency_type"] == "staging_extraction"

        # 3. Approve -> DISPATCH_CONFIRMED must name non-helicopter staging unit
        ev3, int3 = await _drive_graph_stream(
            graph,
            Command(resume={"decision": "approve", "commander_note": "Deploy squad."}),
            thread_id,
        )
        assert int3 == []
        dispatch_ev = next(e for e in ev3 if e["type"] == "DISPATCH_CONFIRMED")
        assert "helicopter" not in dispatch_ev["unit_label"].lower()
        assert dispatch_ev["unit_id"] != "AIR-1"

    asyncio.run(_run_no_heli_replan())


def test_perception_and_risk_analyst_skip_sequential_llm_and_dubai_audit_compliance(
    tmp_path: object,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Confirm deterministic fast perception/risk nodes and Dubai RTA/DCD audit."""
    from pathlib import Path

    from langgraph.types import Command

    from backend.app.agents import graph as graph_mod
    from backend.app.agents.llm import invoke_structured_assessment

    monkeypatch.setenv("LLM_PROVIDER", "mock")
    llm_call_schemas: list[str] = []

    async def _counting_llm(**kwargs):
        llm_call_schemas.append(kwargs["schema"].__name__)
        return await invoke_structured_assessment(**kwargs)

    monkeypatch.setattr(graph_mod, "invoke_structured_assessment", _counting_llm)
    graph_mod.reset_checkpointer()
    graph = graph_mod.build_incident_graph()

    dubai = SITE_CONFIGS["dubai-metro-blue"]
    baseline, _ = run_compute_route(
        site_id="dubai-metro-blue",
        origin=dubai.default_origin,
        destination=dubai.default_destination,
        blocked_points=[],
    )

    async def _run_fast() -> None:
        thread_id = "inc-dubai-fast-01"
        state = graph_mod.build_initial_incident_state(
            incident_id=thread_id,
            site_id="dubai-metro-blue",
            origin=dubai.default_origin,
            destination=dubai.default_destination,
            blocked_points=[],
            primary_route=baseline,
        )
        ev1, int1 = await _drive_graph_stream(graph, state, thread_id)
        assert len(int1) == 1
        thought_agents = [
            e["agent_name"] for e in ev1 if e["type"] == "AGENT_THOUGHT"
        ]
        assert thought_agents == [
            "Perception",
            "RiskAnalyst",
            "RouteNavigator",
            "RouteNavigator",
        ]
        # Only RouteNavigator calls the LLM during trigger (Perception & RiskAnalyst are deterministic <5ms).
        assert llm_call_schemas == ["TacticalPlanDecision"]

    asyncio.run(_run_fast())

    # Verify Dubai Metro audit report compliance authority
    db_url = f"sqlite:///{(Path(str(tmp_path)) / 'dubai_compliance.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    from fastapi.testclient import TestClient

    from backend.app.agents.service import reset_incident_orchestrator
    from backend.app.db.session import reset_db_engine
    from backend.app.main import create_app

    reset_db_engine()
    reset_incident_orchestrator()
    app = create_app()
    with TestClient(app) as client:
        tok = client.post(
            "/api/auth/demo-token",
            json={
                "role": "COMMANDER",
                "tenant_id": "tenant-dubai-dcd",
                "username": "cmd-dubai",
            },
        ).json()["access_token"]
        hdrs = {"Authorization": f"Bearer {tok}"}
        inc = client.post(
            "/api/incidents",
            json={"site_id": "dubai-metro-blue", "incident_id": "inc-dubai-audit"},
            headers=hdrs,
        ).json()
        assert "DCD" in SITE_TELEMETRY_PROFILES[inc["site_id"]].authority
        client.post("/api/incidents/inc-dubai-audit/trigger", json={}, headers=hdrs)
        client.post(
            "/api/incidents/inc-dubai-audit/hitl",
            json={"decision": "approve", "commander_note": "Authorize DCD bypass."},
            headers=hdrs,
        )
        audit = client.get("/api/incidents/inc-dubai-audit/audit", headers=hdrs).json()
        assert audit["compliance_authority"] == "RTA / Dubai Civil Defence (DCD)"


def test_dubai_reject_replan_produces_distinct_corridors_and_deduplicates_invalidations(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Rejecting active bypass forces distinct alternate corridors without duplicate invalidations."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")

    from langgraph.types import Command

    from backend.app.agents.graph import (
        build_incident_graph,
        build_initial_incident_state,
        reset_checkpointer,
    )

    reset_checkpointer()
    graph = build_incident_graph()
    dubai = SITE_CONFIGS["dubai-metro-blue"]
    baseline, _ = run_compute_route(
        site_id="dubai-metro-blue",
        origin=dubai.default_origin,
        destination=dubai.default_destination,
        blocked_points=[],
    )
    mid_lng, mid_lat = baseline.coordinates[len(baseline.coordinates) // 2]

    async def _run_diverse_replans() -> None:
        thread_id = "inc-dubai-diverse-01"
        state = build_initial_incident_state(
            incident_id=thread_id,
            site_id="dubai-metro-blue",
            origin=dubai.default_origin,
            destination=dubai.default_destination,
            blocked_points=[
                {"lng": mid_lng, "lat": mid_lat, "radius_m": 120.0},
                # Near-duplicate within 15m -> must deduplicate to 1 invalidation call
                {"lng": mid_lng + 0.00005, "lat": mid_lat + 0.00004, "radius_m": 150.0},
            ],
            primary_route=baseline,
        )

        ev1, int1 = await _drive_graph_stream(graph, state, thread_id)
        assert len(int1) == 1
        inv_calls_1 = [
            e
            for e in ev1
            if e["type"] == "TOOL_CALL" and e["tool_name"] == "invalidate_edges_near"
        ]
        assert len(inv_calls_1) == 1
        assert "radius_m=150.0" in inv_calls_1[0]["args_summary"]

        snap1 = await graph.aget_state({"configurable": {"thread_id": thread_id}})
        route1_edges = list(snap1.values["alternate_route_edge_keys"])
        route1_coords = list(snap1.values["alternate_route"]["coordinates"])

        # Replan #1 -> penalized edges of route1 force genuinely distinct corridor
        ev2, int2 = await _drive_graph_stream(
            graph,
            Command(
                resume={
                    "decision": "reject_replan",
                    "commander_note": "Commander rejected route — compute an alternate safe bypass corridor.",
                }
            ),
            thread_id,
        )
        assert len(int2) == 1
        inv_calls_2 = [
            e
            for e in ev2
            if e["type"] == "TOOL_CALL" and e["tool_name"] == "invalidate_edges_near"
        ]
        assert len(inv_calls_2) == 1
        snap2 = await graph.aget_state({"configurable": {"thread_id": thread_id}})
        route2_edges = list(snap2.values["alternate_route_edge_keys"])
        route2_coords = list(snap2.values["alternate_route"]["coordinates"])
        assert route2_edges != route1_edges
        assert route2_coords != route1_coords

        # Replan #2 -> cumulative penalized routes keep pushing onto a different path
        _ev3, int3 = await _drive_graph_stream(
            graph,
            Command(
                resume={
                    "decision": "reject_replan",
                    "commander_note": "",
                }
            ),
            thread_id,
        )
        assert len(int3) == 1
        snap3 = await graph.aget_state({"configurable": {"thread_id": thread_id}})
        route3_edges = list(snap3.values["alternate_route_edge_keys"])
        assert route3_edges != route2_edges
        assert route3_edges != route1_edges

    asyncio.run(_run_diverse_replans())


def test_slow_ollama_timeout_and_generic_replan_skip_never_fail(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Slow/malformed Ollama falls back deterministically with visible warning; live mode never skips generic replans."""
    from langgraph.types import Command

    from langgraph.types import Command

    from backend.app.agents import graph as graph_mod
    from backend.app.agents import llm as llm_mod

    class _SlowBrokenModel:
        class _Structured:
            async def ainvoke(self, messages: object) -> object:
                await asyncio.sleep(2.0)
                return {"raw": "not-json"}

        def with_structured_output(self, schema: object, **kwargs: object) -> object:
            return self._Structured()

        async def ainvoke(self, messages: object) -> object:
            await asyncio.sleep(2.0)
            return "not-json"

    ollama_cfg = Settings(
        _env_file=None,
        llm_provider="ollama",
        llm_timeout_s=0.3,
        llm_max_tokens=512,
        ollama_base_url="http://127.0.0.1:11434",
        ollama_model="hermes3:8b",
    )
    monkeypatch.setattr(llm_mod, "get_chat_model", lambda cfg=None: _SlowBrokenModel())

    async def _run_timeout_test() -> None:
        decision = await invoke_structured_assessment(
            schema=llm_mod.TacticalPlanDecision,
            system_prompt="Plan response.",
            user_prompt="site=dubai-metro-blue\nreplan_count=0\ncommander_note=",
            settings=ollama_cfg,
            timeout_s=0.3,
        )
        assert isinstance(decision, llm_mod.TacticalPlanDecision)
        assert decision.selected_unit_id == "DCD-2"
        assert llm_mod.did_last_llm_use_fallback() is True

    asyncio.run(_run_timeout_test())

    # Verify live ollama generic replan invokes TacticalPlanDecision cleanly and logs fallback warning when timed out
    monkeypatch.setenv("LLM_PROVIDER", "ollama")
    monkeypatch.setenv("LLM_TIMEOUT_S", "0.3")
    seen_schemas: list[str] = []
    orig_invoke = llm_mod.invoke_structured_assessment

    async def _spying_invoke(**kwargs: object) -> object:
        seen_schemas.append(kwargs["schema"].__name__)  # type: ignore[attr-defined]
        return await orig_invoke(settings=ollama_cfg, timeout_s=0.3, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(graph_mod, "invoke_structured_assessment", _spying_invoke)

    graph_mod.reset_checkpointer()
    graph = graph_mod.build_incident_graph()
    dubai = SITE_CONFIGS["dubai-metro-blue"]
    baseline, _ = run_compute_route(
        site_id="dubai-metro-blue",
        origin=dubai.default_origin,
        destination=dubai.default_destination,
        blocked_points=[],
    )

    async def _run_live_generic_replan() -> None:
        tid = "inc-generic-live-01"
        state = graph_mod.build_initial_incident_state(
            incident_id=tid,
            site_id="dubai-metro-blue",
            origin=dubai.default_origin,
            destination=dubai.default_destination,
            blocked_points=[],
            primary_route=baseline,
        )
        await _drive_graph_stream(graph, state, tid)
        seen_schemas.clear()
        ev2, _ = await _drive_graph_stream(
            graph,
            Command(
                resume={
                    "decision": "reject_replan",
                    "commander_note": "Commander rejected route — compute an alternate safe bypass corridor.",
                }
            ),
            tid,
        )
        assert seen_schemas == ["TacticalPlanDecision"]
        assert any(
            e["type"] == "AGENT_THOUGHT" and "fallback" in e["step"]
            for e in ev2
        )

    asyncio.run(_run_live_generic_replan())


def test_inverted_aerial_negation_and_context_aware_rejection(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Inverted negation like 'helicopter air-1 isnt available' and bare aerial rejection pivot to staging."""
    from langgraph.types import Command

    from backend.app.agents import llm as llm_mod
    from backend.app.agents.graph import (
        build_incident_graph,
        build_initial_incident_state,
        reset_checkpointer,
    )

    prompt = "currently helicopter air-1 isnt available, please plan another work around"
    det = llm_mod.extract_deterministic_constraints(prompt)
    assert det.allow_aerial is False
    assert det.force_aerial is False
    assert det.contingency_preference == "staging_extraction"

    # Also test apostrophe-free & reverse-order negation forms
    for variant in (
        "air-1 helicopter is broken and down",
        "choppers offline, workaround route needed",
        "cant fly heli today, use ground road",
    ):
        parsed = llm_mod.extract_deterministic_constraints(variant)
        assert parsed.allow_aerial is False, variant
        assert parsed.force_aerial is False, variant

    # LLM JSON returning allow_aerial=True/force_aerial=True MUST NOT override deterministic negation
    async def _bad_llm_override(**kwargs: object) -> llm_mod.CommanderConstraints:
        return llm_mod.CommanderConstraints(allow_aerial=True, force_aerial=True)

    ollama_cfg = Settings(
        _env_file=None,
        llm_provider="ollama",
        ollama_base_url="http://127.0.0.1:11434",
        ollama_model="hermes3:8b",
    )
    monkeypatch.setattr(llm_mod, "invoke_structured_assessment", _bad_llm_override)
    merged = asyncio.run(llm_mod.parse_commander_constraints(prompt, settings=ollama_cfg))
    assert merged.allow_aerial is False
    assert merged.force_aerial is False
    assert merged.contingency_preference == "staging_extraction"

    # End-to-end LangGraph check on flood-response
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    reset_checkpointer()
    graph = build_incident_graph()
    flood = SITE_CONFIGS["flood-response"]
    baseline, _ = run_compute_route(
        site_id="flood-response",
        origin=flood.default_origin,
        destination=flood.default_destination,
        blocked_points=[],
    )
    mid_lng, mid_lat = baseline.coordinates[len(baseline.coordinates) // 2]

    async def _run_teesta_inverted_negation() -> None:
        tid = "inc-teesta-isnt-01"
        state = build_initial_incident_state(
            incident_id=tid,
            site_id="flood-response",
            origin=flood.default_origin,
            destination=flood.default_destination,
            blocked_points=[{"lng": mid_lng, "lat": mid_lat, "radius_m": 500.0}],
            primary_route=baseline,
        )
        _ev1, int1 = await _drive_graph_stream(graph, state, tid)
        assert len(int1) == 1
        snap1 = await graph.aget_state({"configurable": {"thread_id": tid}})
        assert snap1.values["alternate_route"]["mode"] == "aerial"

        ev2, int2 = await _drive_graph_stream(
            graph,
            Command(resume={"decision": "reject_replan", "commander_note": prompt}),
            tid,
        )
        assert len(int2) == 1
        snap2 = await graph.aget_state({"configurable": {"thread_id": tid}})
        assert snap2.values["alternate_route"]["mode"] == "ground"
        assert snap2.values["alternate_route"]["contingency_type"] == "staging_extraction"
        assert snap2.values["proposal"]["applied_constraints"]["allow_aerial"] is False
        assert snap2.values["proposal"]["applied_constraints"]["force_aerial"] is False
        assert "AIR-1" in snap2.values["excluded_units"]
        assert (
            snap2.values["proposal"]["responder_unit_label"]
            == "SDRF Swift-Water & Rope-Bridge Squad"
        )
        route_ev = next(e for e in ev2 if e["type"] == "ROUTE_COMPUTED")
        assert route_ev["mode"] == "ground"
        assert route_ev["contingency_type"] == "staging_extraction"

        # Context-aware fallback on a brand-new incident rejected with empty note
        tid2 = "inc-teesta-bare-reject-01"
        state2 = build_initial_incident_state(
            incident_id=tid2,
            site_id="flood-response",
            origin=flood.default_origin,
            destination=flood.default_destination,
            blocked_points=[{"lng": mid_lng, "lat": mid_lat, "radius_m": 500.0}],
            primary_route=baseline,
        )
        await _drive_graph_stream(graph, state2, tid2)
        await _drive_graph_stream(
            graph,
            Command(resume={"decision": "reject_replan", "commander_note": ""}),
            tid2,
        )
        snap_bare = await graph.aget_state({"configurable": {"thread_id": tid2}})
        assert snap_bare.values["alternate_route"]["mode"] == "ground"
        assert (
            snap_bare.values["alternate_route"]["contingency_type"]
            == "staging_extraction"
        )
        assert snap_bare.values["proposal"]["applied_constraints"]["allow_aerial"] is False

    asyncio.run(_run_teesta_inverted_negation())


def test_site_telemetry_crew_totals_match_scenarios() -> None:
    """Verify backend anonymized crew totals and fleet manifest tool match frontend scenarios."""
    from backend.app.agents.tools import SITE_FLEET_MANIFEST, run_query_available_fleet

    assert set(SITE_CONFIGS.keys()) == {"dubai-metro-blue", "mine-crisis", "flood-response"}
    assert set(SITE_TELEMETRY_PROFILES.keys()) == {"dubai-metro-blue", "mine-crisis", "flood-response"}
    assert set(SITE_FLEET_MANIFEST.keys()) == {"dubai-metro-blue", "mine-crisis", "flood-response"}

    assert SITE_TELEMETRY_PROFILES["mine-crisis"].total_site_crew == 42
    assert SITE_TELEMETRY_PROFILES["mine-crisis"].sector_crew == {"S1": 25, "S4": 17}
    assert SITE_TELEMETRY_PROFILES["flood-response"].total_site_crew == 58
    assert SITE_TELEMETRY_PROFILES["flood-response"].sector_crew == {"S1": 34, "S4": 24}
    assert SITE_TELEMETRY_PROFILES["dubai-metro-blue"].total_site_crew == 52
    assert SITE_TELEMETRY_PROFILES["dubai-metro-blue"].sector_crew == {"S1": 38, "S4": 14}

    for site_id in SITE_CONFIGS:
        assets, trace = run_query_available_fleet(site_id)
        assert len(assets) == len(SITE_FLEET_MANIFEST[site_id]) == 5
        assert trace.tool_name == "query_available_fleet"
        assert trace.latency_ms >= 0.0001
        first_uid = assets[0]["unit_id"]
        filtered, trace2 = run_query_available_fleet(site_id, excluded_unit_ids=[first_uid])
        assert all(a["unit_id"] != first_uid for a in filtered)
        assert len(filtered) == 4
        assert trace2.tool_name == "query_available_fleet"


def test_unit_exclusion_reassignment_and_mine_replan_cycle(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Rejecting Ambulance 2 as stuck assigns backup unit and computes alternate corridor."""
    from langgraph.types import Command
    from backend.app.agents import llm as llm_mod
    from backend.app.agents.graph import (
        build_incident_graph,
        build_initial_incident_state,
        reset_checkpointer,
    )
    from backend.app.agents.tools import resolve_responder_for_route

    directive = (
        "Ambulance 2 is stuck in traffic, make use of other resources which is available"
    )
    parsed = llm_mod.extract_deterministic_constraints(
        directive,
        current_unit_label="Ambulance 2",
    )
    assert parsed.switch_resource is True
    assert "Ambulance 2" in parsed.excluded_units
    assert parsed.avoid_keywords == []

    # Generic phrases also resolve exclusions against the current proposed responder
    parsed_unit_2 = llm_mod.extract_deterministic_constraints(
        "Unit 2 unavailable",
        current_unit_label="Ambulance 2",
    )
    assert parsed_unit_2.switch_resource is True
    assert "Ambulance 2" in parsed_unit_2.excluded_units

    parsed_swap = llm_mod.extract_deterministic_constraints(
        "use another team; swap responder",
        current_unit_label="DCD Tunnel Rescue Unit 2",
    )
    assert parsed_swap.switch_resource is True
    assert "DCD Tunnel Rescue Unit 2" in parsed_swap.excluded_units

    # Pool fallback order verification
    assert resolve_responder_for_route("mine-crisis", "ground") == ("AMB-2", "Ambulance 2")
    assert resolve_responder_for_route(
        "mine-crisis", "ground", excluded_units=["Ambulance 2"]
    ) == ("AMB-1", "Ambulance 1 - Backup Trauma")
    assert resolve_responder_for_route(
        "mine-crisis",
        "ground",
        excluded_units=["Ambulance 2", "Ambulance 1 - Backup Trauma"],
    ) == ("MRS-ALPHA", "Mine Rescue Squad Alpha")

    # End-to-end LangGraph regression on mine-crisis Cycle #1 -> Cycle #2 -> Approve
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    reset_checkpointer()
    graph = build_incident_graph()
    mine = SITE_CONFIGS["mine-crisis"]
    baseline, _ = run_compute_route(
        site_id="mine-crisis",
        origin=mine.default_origin,
        destination=mine.default_destination,
        blocked_points=[],
    )
    mid_lng, mid_lat = baseline.coordinates[len(baseline.coordinates) // 2]

    async def _run_mine_reassignment() -> None:
        tid = "inc-mine-reassign-01"
        state = build_initial_incident_state(
            incident_id=tid,
            site_id="mine-crisis",
            origin=mine.default_origin,
            destination=mine.default_destination,
            blocked_points=[{"lng": mid_lng, "lat": mid_lat, "radius_m": 75.0}],
            primary_route=baseline,
        )
        ev1, int1 = await _drive_graph_stream(graph, state, tid)
        assert len(int1) == 1
        assert any(
            e["type"] == "TOOL_CALL" and e["tool_name"] == "query_available_fleet"
            for e in ev1
        )
        snap1 = await graph.aget_state({"configurable": {"thread_id": tid}})
        proposal1 = snap1.values["proposal"]
        route1 = snap1.values["alternate_route"]
        assert proposal1["responder_unit_id"] == "AMB-2"
        assert proposal1["responder_unit_label"] == "Ambulance 2"

        ev2, int2 = await _drive_graph_stream(
            graph,
            Command(resume={"decision": "reject_replan", "commander_note": directive}),
            tid,
        )
        assert len(int2) == 1
        assert any(
            e["type"] == "TOOL_CALL" and e["tool_name"] == "query_available_fleet"
            for e in ev2
        )
        snap2 = await graph.aget_state({"configurable": {"thread_id": tid}})
        proposal2 = snap2.values["proposal"]
        route2 = snap2.values["alternate_route"]

        assert proposal2["replan_count"] == 1
        assert proposal2["responder_unit_id"] == "AMB-1"
        assert proposal2["responder_unit_label"] == "Ambulance 1 - Backup Trauma"
        assert (
            proposal2["primary_vs_alternate_delta"]["responder_unit_label"]
            == "Ambulance 1 - Backup Trauma"
        )
        assert "Ambulance 2" in proposal2["applied_constraints"]["excluded_units"]
        assert proposal2["applied_constraints"]["switch_resource"] is True
        assert "Proposed reassignment from Ambulance 2 to Ambulance 1" in proposal2["proposal_summary"]
        assert route2["mode"] == "ground"
        assert (
            snap2.values["alternate_route_edge_keys"]
            != snap1.values["alternate_route_edge_keys"]
            or route2["coordinates"] != route1["coordinates"]
        )
        assert any(e["type"] == "HITL_DECISION" for e in ev2)

        ev3, int3 = await _drive_graph_stream(
            graph,
            Command(resume={"decision": "approve", "commander_note": "Approved backup unit"}),
            tid,
        )
        assert int3 == []
        dispatch_ev = next(e for e in ev3 if e["type"] == "DISPATCH_CONFIRMED")
        assert dispatch_ev["unit_id"] == "AMB-1"
        assert dispatch_ev["unit_label"] == "Ambulance 1 - Backup Trauma"

    asyncio.run(_run_mine_reassignment())


def test_live_llm_tactical_decision_and_json_repair_without_regex_override(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify live ChatOpenAI JSON controls unit choice/rationales directly and repairs malformed JSON once."""
    import json as py_json
    from langgraph.types import Command
    from backend.app.agents import llm as llm_mod
    from backend.app.agents.graph import (
        build_incident_graph,
        build_initial_incident_state,
        reset_checkpointer,
    )

    custom_plan = {
        "selected_unit_id": "MRS-ALPHA",
        "newly_excluded_unit_ids": ["AMB-2", "AMB-1"],
        "allow_aerial": True,
        "force_aerial": False,
        "allow_staging_contingency": False,
        "avoid_keywords": ["sector 2 gate"],
        "force_alternate_corridor": True,
        "applied_constraint_badges": [
            "Excluded: Ambulance 2",
            "Excluded: Ambulance 1",
            "Rescue Squad Priority",
        ],
        "tactical_summary": "Deploying Mine Rescue Squad Alpha with hydraulic extrication along upper haul road.",
        "safety_rationale": "Custom LLM rationale: slope gas monitoring and heavy extrication required.",
    }

    class _MockLiveTransportModel:
        def __init__(self) -> None:
            self.repair_calls = 0

        class _BrokenStructured:
            async def ainvoke(self, messages: object) -> object:
                return {"raw": "{'selected_unit_id': 'MRS-ALPHA', broken json", "parsed": None}

        def with_structured_output(self, schema: object, **kwargs: object) -> object:
            return self._BrokenStructured()

        async def ainvoke(self, messages: object) -> object:
            # Repair retry receives broken output from structured invoke and fixes it into valid JSON
            self.repair_calls += 1
            return py_json.dumps(custom_plan)

    fake_model = _MockLiveTransportModel()
    monkeypatch.setenv("LLM_PROVIDER", "ollama")
    monkeypatch.setenv("LLM_TIMEOUT_S", "15")
    monkeypatch.setattr(llm_mod, "get_chat_model", lambda cfg=None: fake_model)

    reset_checkpointer()
    graph = build_incident_graph()
    mine = SITE_CONFIGS["mine-crisis"]
    baseline, _ = run_compute_route(
        site_id="mine-crisis",
        origin=mine.default_origin,
        destination=mine.default_destination,
        blocked_points=[],
    )

    async def _run_live_llm_override_check() -> None:
        tid = "inc-live-llm-json-01"
        state = build_initial_incident_state(
            incident_id=tid,
            site_id="mine-crisis",
            origin=mine.default_origin,
            destination=mine.default_destination,
            blocked_points=[
                {
                    "lng": mine.default_hazard_point[0],
                    "lat": mine.default_hazard_point[1],
                    "radius_m": 75.0,
                }
            ],
            primary_route=baseline,
        )
        ev1, int1 = await _drive_graph_stream(graph, state, tid)
        assert len(int1) == 1
        snap1 = await graph.aget_state({"configurable": {"thread_id": tid}})
        prop1 = snap1.values["proposal"]
        # LLM chose MRS-ALPHA directly with NO regex override & repaired malformed JSON in 1 retry
        assert fake_model.repair_calls == 1
        assert prop1["responder_unit_id"] == "MRS-ALPHA"
        assert prop1["responder_unit_label"] == "Mine Rescue Squad Alpha"
        assert (
            prop1["safety_rationale"]
            == "Custom LLM rationale: slope gas monitoring and heavy extrication required."
        )
        assert "Rescue Squad Priority" in prop1["applied_constraint_badges"]
        assert (
            "hydraulic extrication"
            in prop1["tactical_summary"].lower()
        )
        assert not any(
            e["type"] == "AGENT_THOUGHT" and "fallback" in e["step"]
            for e in ev1
        )

        # Approve and confirm DISPATCH_CONFIRMED preserves MRS-ALPHA cleanly
        ev_app, _ = await _drive_graph_stream(
            graph,
            Command(resume={"decision": "approve", "commander_note": "Confirmed."}),
            tid,
        )
        dispatch_ev = next(e for e in ev_app if e["type"] == "DISPATCH_CONFIRMED")
        assert dispatch_ev["unit_id"] == "MRS-ALPHA"
        assert dispatch_ev["unit_label"] == "Mine Rescue Squad Alpha"

    asyncio.run(_run_live_llm_override_check())


def test_dual_clock_timeline_and_natural_language_fleet_sync_end_to_end(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path,
) -> None:
    """Natural-language resource addition + stuck exclusion + avoided corridor sync through DB & WS."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    db_url = f"sqlite:///{(tmp_path / 'fleet_timeline.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    from fastapi.testclient import TestClient

    from backend.app.agents.service import (
        get_incident_orchestrator,
        reset_incident_orchestrator,
    )
    from backend.app.db.session import reset_db_engine
    from backend.app.main import create_app

    reset_db_engine()
    reset_incident_orchestrator()
    app = create_app()

    with TestClient(app) as client:
        token = client.post(
            "/api/auth/demo-token",
            json={
                "role": "COMMANDER",
                "tenant_id": "tenant-dubai-5b",
                "username": "cmd-5b",
            },
        ).json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        created = client.post(
            "/api/incidents",
            json={"site_id": "dubai-metro-blue", "incident_id": "inc-fleet-5b"},
            headers=headers,
        )
        assert created.status_code == 201
        created_data = created.json()
        assert len(created_data["fleet_manifest"]) >= 5

        trig = client.post(
            "/api/incidents/inc-fleet-5b/trigger",
            json={},
            headers=headers,
        )
        assert trig.status_code == 200
        trig_data = trig.json()
        timeline_1 = trig_data["operational_timeline"]
        assert any(row["source"] == "AI_COMPUTE" and (row["measured_ai_ms"] or 0) > 0 for row in timeline_1)
        assert any(row["source"] == "FIELD_OPS" and row["measured_ai_ms"] is None for row in timeline_1)

        with client.websocket_connect(f"/ws/incidents/inc-fleet-5b?token={token}") as ws:
            handshake = ws.receive_json()
            assert handshake["type"] == "SESSION_READY"

            replan = client.post(
                "/api/incidents/inc-fleet-5b/hitl",
                json={
                    "decision": "reject_replan",
                    "commander_note": "deploy a mutual-aid rescue bus and mark DCD-2 stuck and avoid Ras Al Khor",
                },
                headers=headers,
            )
            assert replan.status_code == 200
            replan_data = replan.json()

            seen_frames: list[dict] = []
            for _ in range(25):
                frame = ws.receive_json()
                RISK_ENGINE_EVENT_ADAPTER.validate_python(frame)
                seen_frames.append(frame)
                if frame["type"] == "HITL_REQUIRED":
                    break

            fleet_frames = [f for f in seen_frames if f["type"] == "FLEET_UPDATED"]
            assert len(fleet_frames) >= 1
            latest_fleet = fleet_frames[-1]
            assert "DCD-2" in latest_fleet["excluded_unit_ids"]
            assert any("ras al khor" in c.lower() for c in latest_fleet["avoided_corridors"])
            assert any(
                "rescue bus" in r["name"].lower() and r["added_by_commander"] is True and r["status"] == "NEWLY_DEPLOYED"
                for r in latest_fleet["fleet_manifest"]
            )
            assert any(
                tr["tool_name"] == "update_fleet_manifest"
                for tr in replan_data["tool_traces"]
            )
            assert any(u["unit_id"] == "DCD-2" and u["status"] == "STUCK" for u in replan_data["fleet_manifest"])
            assert any(u["added_by_commander"] for u in replan_data["fleet_manifest"])

            approved = client.post(
                "/api/incidents/inc-fleet-5b/hitl",
                json={"decision": "approve", "commander_note": "Confirmed deployment."},
                headers=headers,
            )
            assert approved.status_code == 200
            approved_data = approved.json()
            assert approved_data["status"] == "RESOLVED"
            resolved_timeline = approved_data["operational_timeline"]
            ai_rows = [r for r in resolved_timeline if r["source"] == "AI_COMPUTE"]
            field_rows = [r for r in resolved_timeline if r["source"] == "FIELD_OPS"]
            assert len(ai_rows) >= 2
            assert len(field_rows) >= 4
            assert field_rows[-1]["offset_seconds"] > approved_data["alternate_route"]["eta_seconds"]

        # Cold rehydrate from DB + Audit endpoint
        get_incident_orchestrator()._incidents.clear()
        audit = client.get("/api/incidents/inc-fleet-5b/audit", headers=headers)
        assert audit.status_code == 200
        audit_data = audit.json()
        assert any(u["unit_id"] == "DCD-2" and u["status"] == "STUCK" for u in audit_data["fleet_manifest"])
        assert any(u["added_by_commander"] for u in audit_data["fleet_manifest"])
        assert len(audit_data["operational_timeline"]) == len(resolved_timeline)
        assert any("ras al khor" in c.lower() for c in audit_data["avoided_corridors"])


def test_citizen_intel_and_corridor_clearance_tools_ground_on_real_graphs() -> None:
    """Verify CitizenIntel snapping/impact & CorridorClearance LAC/dispatch tools per theater."""
    from backend.app.agents.tools import (
        ALL_AGENT_TOOLS,
        get_citizen_intake_channel,
        run_compute_route,
        run_compute_route_lac_sectors,
        run_dispatch_corridor_clearance,
        run_ingest_citizen_report,
        run_validate_corridor_impact,
    )
    from backend.app.routing.sites import SITE_CONFIGS

    tool_names = {t.name for t in ALL_AGENT_TOOLS}
    assert {
        "ingest_citizen_report",
        "validate_corridor_impact",
        "compute_route_lac_sectors",
        "dispatch_corridor_clearance",
    }.issubset(tool_names)

    assert get_citizen_intake_channel("dubai-metro-blue") == "RTA MADINATI"
    assert get_citizen_intake_channel("flood-response") == "ERSS DIAL-112"
    assert get_citizen_intake_channel("mine-crisis") == "PIT RADIO"

    # Check CitizenIntel tools against real Dubai graph
    dubai = SITE_CONFIGS["dubai-metro-blue"]
    dubai_route, _ = run_compute_route(
        site_id="dubai-metro-blue",
        origin=dubai.default_origin,
        destination=dubai.default_destination,
    )
    mid_coord = dubai_route.coordinates[len(dubai_route.coordinates) // 2]

    rec, ingest_trace = run_ingest_citizen_report(
        site_id="dubai-metro-blue",
        coord=mid_coord,
        sanitized_report="Fuel tanker jackknifed across Nad Al Hamar ramp.",
        channel_source=None,
        source_mode="manual",
        radius_m=150.0,
        reporter_contact_redacted=True,
        pii_redactions_count=1,
    )
    assert rec["channel_source"] == "RTA MADINATI"
    assert ingest_trace.tool_name == "ingest_citizen_report"
    assert ingest_trace.latency_ms >= 0.0

    impact, impact_trace = run_validate_corridor_impact(
        site_id="dubai-metro-blue",
        report_record=rec,
        active_route_coords=dubai_route.coordinates,
    )
    assert impact["corridor_impacted"] is True
    assert impact["invalidated_edges_count"] >= 1
    assert impact_trace.tool_name == "validate_corridor_impact"

    # Off-corridor check should mark non-impacted
    far_rec, _ = run_ingest_citizen_report(
        site_id="dubai-metro-blue",
        coord=(55.3410, 25.1710),
        sanitized_report="Minor fender-bender in distant parking bay.",
        channel_source="RTA MADINATI",
        source_mode="manual",
        radius_m=60.0,
        reporter_contact_redacted=False,
        pii_redactions_count=0,
    )
    far_impact, _ = run_validate_corridor_impact(
        site_id="dubai-metro-blue",
        report_record=far_rec,
        active_route_coords=dubai_route.coordinates,
    )
    assert far_impact["corridor_impacted"] is False
    assert far_impact["status_label"] == "MONITORED (NO CORRIDOR IMPACT)"

    # Check CorridorClearance across all 3 jurisdictions
    expected_keywords = {
        "dubai-metro-blue": ("Telecom LAC", "RTA ITS", "VMS", "DCAS"),
        "flood-response": ("SACHET", "Dial-112", "DDMA"),
        "mine-crisis": ("TETRA", "DGMS", "Ballari"),
    }
    for site_id, markers in expected_keywords.items():
        cfg = SITE_CONFIGS[site_id]
        route, _ = run_compute_route(
            site_id=site_id,
            origin=cfg.default_origin,
            destination=cfg.default_destination,
        )
        sectors, lac_trace = run_compute_route_lac_sectors(
            site_id=site_id,
            route_coords=route.coordinates,
        )
        assert 2 <= len(sectors) <= 4
        assert lac_trace.tool_name == "compute_route_lac_sectors"
        assert all(s["lac_code"].startswith("LAC-") for s in sectors)

        clr, clr_trace = run_dispatch_corridor_clearance(
            site_id=site_id,
            responder_unit="Primary Unit",
            route_id=route.route_id,
            lac_sectors=sectors,
        )
        assert clr_trace.tool_name == "dispatch_corridor_clearance"
        joined = " ".join(
            f"{ch['agency']} {ch['protocol']} {ch['message']}"
            for ch in clr["clearance_channels"]
        )
        for kw in markers:
            assert kw.lower() in joined.lower()


def test_corridor_clearance_node_blocks_unapproved_and_fires_auto_post_hitl(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify CorridorClearance rejects pre-approval and executes automatically on APPROVE."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")

    from langgraph.types import Command

    from backend.app.agents import graph as graph_mod
    from backend.app.agents.tools import run_compute_route
    from backend.app.routing.sites import SITE_CONFIGS

    cfg = SITE_CONFIGS["dubai-metro-blue"]
    baseline, _ = run_compute_route(
        site_id="dubai-metro-blue",
        origin=cfg.default_origin,
        destination=cfg.default_destination,
    )
    unapproved_state = graph_mod.build_initial_incident_state(
        incident_id="inc-unauth-clr",
        site_id="dubai-metro-blue",
        origin=cfg.default_origin,
        destination=cfg.default_destination,
        primary_route=baseline,
    )
    with pytest.raises(PermissionError):
        asyncio.run(graph_mod.corridor_clearance_node(unapproved_state))

    graph_mod.reset_checkpointer()
    graph = graph_mod.build_incident_graph()

    async def _run_auto_clearance() -> None:
        ev1, ints = await _drive_graph_stream(graph, unapproved_state, "inc-auto-clr-01")
        assert len(ints) == 1
        assert not any(e["type"] == "CORRIDOR_CLEARANCE_DISPATCHED" for e in ev1)

        ev2, _ = await _drive_graph_stream(
            graph,
            Command(resume={"decision": "approve", "commander_note": "Cleared."}),
            "inc-auto-clr-01",
        )
        types_2 = [e["type"] for e in ev2]
        assert "CORRIDOR_CLEARANCE_DISPATCHED" in types_2
        assert "DISPATCH_CONFIRMED" in types_2
        assert "INCIDENT_RESOLVED" in types_2
        clr_idx = types_2.index("CORRIDOR_CLEARANCE_DISPATCHED")
        res_idx = types_2.index("INCIDENT_RESOLVED")
        assert clr_idx < res_idx
        clr_ev = next(e for e in ev2 if e["type"] == "CORRIDOR_CLEARANCE_DISPATCHED")
        assert len(clr_ev["clearance"]["lac_sectors"]) >= 2
        assert clr_ev["clearance"]["signal_preemptions_count"] >= 2
        resolved_ev = next(e for e in ev2 if e["type"] == "INCIDENT_RESOLVED")
        assert any(
            row["phase"].startswith("corridor_clearance") or "LAC" in row["label"]
            for row in resolved_ev["operational_timeline"]
        )

    asyncio.run(_run_auto_clearance())


def test_citizen_report_corridor_impact_gating_and_llm_prompt_context(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path,
) -> None:
    """Off-corridor report is MONITORED without HITL churn; on-corridor replans with citation."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    db_url = f"sqlite:///{(tmp_path / 'citizen_gating.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    from fastapi.testclient import TestClient

    from langgraph.types import Command

    from backend.app.agents import graph as graph_mod
    from backend.app.agents.llm import invoke_structured_assessment
    from backend.app.agents.service import reset_incident_orchestrator
    from backend.app.db.session import reset_db_engine
    from backend.app.main import create_app

    captured_planner_prompts: list[str] = []

    async def _spy_llm(**kwargs):
        schema = kwargs.get("schema")
        if schema is not None and schema.__name__ == "TacticalPlanDecision":
            captured_planner_prompts.append(str(kwargs.get("user_prompt", "")))
        return await invoke_structured_assessment(**kwargs)

    monkeypatch.setattr(graph_mod, "invoke_structured_assessment", _spy_llm)

    reset_db_engine()
    reset_incident_orchestrator()
    app = create_app()

    with TestClient(app) as client:
        token = client.post(
            "/api/auth/demo-token",
            json={"role": "COMMANDER", "tenant_id": "tenant-cit-01", "username": "cmd"},
        ).json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        client.post(
            "/api/incidents",
            json={"site_id": "dubai-metro-blue", "incident_id": "inc-cit-gate"},
            headers=headers,
        )
        trig = client.post(
            "/api/incidents/inc-cit-gate/trigger",
            json={},
            headers=headers,
        ).json()
        assert trig["status"] == "AWAITING_APPROVAL"
        assert trig["replan_count"] == 0

        # 1) Far off-corridor report -> stored + monitored, NO unnecessary replan!
        far_resp = client.post(
            "/api/incidents/inc-cit-gate/citizen-reports",
            json={
                "coord": [55.3410, 25.1710],
                "report_text": "Minor shoulder breakdown far from active corridor.",
                "radius_m": 60.0,
                "source_mode": "manual",
            },
            headers=headers,
        )
        assert far_resp.status_code == 200
        far_data = far_resp.json()
        assert far_data["replan_count"] == 0
        assert len(far_data["citizen_reports"]) == 1
        assert far_data["citizen_reports"][0]["corridor_impacted"] is False
        assert far_data["citizen_reports"][0]["status_label"] == "MONITORED (NO CORRIDOR IMPACT)"

        # 2) On-corridor report along alternate route -> replan + cite RTA MADINATI in prompt!
        alt_coords = far_data["alternate_route"]["coordinates"]
        mid_lng, mid_lat = alt_coords[len(alt_coords) // 2]
        captured_planner_prompts.clear()

        hit_resp = client.post(
            "/api/incidents/inc-cit-gate/citizen-reports",
            json={
                "coord": [mid_lng, mid_lat],
                "report_text": "Garbage truck stalled blocking both westbound lanes.",
                "reporter_contact": "+971505559999",
                "radius_m": 150.0,
                "source_mode": "manual",
            },
            headers=headers,
        )
        assert hit_resp.status_code == 200
        hit_data = hit_resp.json()
        assert hit_data["replan_count"] == 1
        assert hit_data["status"] == "AWAITING_APPROVAL"
        assert len(hit_data["citizen_reports"]) == 2
        assert hit_data["citizen_reports"][1]["corridor_impacted"] is True
        assert "RTA MADINATI" in hit_data["citizen_reports"][1]["channel_source"]
        assert "+971505559999" not in str(hit_data)
        assert any(
            "RTA MADINATI" in p and "Garbage truck stalled" in p
            for p in captured_planner_prompts
        )


def test_citizen_intel_confidence_gate_and_dubai_police_eye_and_ec3_clearance(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path,
) -> None:
    """Verify <0.75 anti-spoofing gate skips invalidation/HITL, Dubai Police Eye replans, and EC3 metrics populate."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    db_url = f"sqlite:///{(tmp_path / 'citizen_conf_ec3.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    from fastapi.testclient import TestClient

    from backend.app.agents.service import reset_incident_orchestrator
    from backend.app.db.session import reset_db_engine
    from backend.app.main import create_app

    reset_db_engine()
    reset_incident_orchestrator()
    app = create_app()

    with TestClient(app) as client:
        token = client.post(
            "/api/auth/demo-token",
            json={"role": "COMMANDER", "tenant_id": "tenant-ec3-01", "username": "cmd"},
        ).json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        client.post(
            "/api/incidents",
            json={"site_id": "dubai-metro-blue", "incident_id": "inc-ec3-dubai"},
            headers=headers,
        )
        trig = client.post(
            "/api/incidents/inc-ec3-dubai/trigger",
            json={},
            headers=headers,
        ).json()
        assert trig["status"] == "AWAITING_APPROVAL"
        alt_coords = trig["alternate_route"]["coordinates"]
        mid_lng, mid_lat = alt_coords[len(alt_coords) // 2]

        # 1) Low-confidence uncorroborated noise report (< 0.75) even on corridor:
        # Must sanitize PII, persist, and tag UNVERIFIED_NOISE without edge invalidation or replanning.
        noise_resp = client.post(
            "/api/incidents/inc-ec3-dubai/citizen-reports",
            json={
                "coord": [mid_lng, mid_lat],
                "report_text": "unconfirmed rumor maybe slow near EID 784-1992-7654321-1",
                "hazard_type": "structural_crack",
                "radius_m": 150.0,
                "source_mode": "manual",
            },
            headers=headers,
        )
        assert noise_resp.status_code == 200
        noise_data = noise_resp.json()
        assert noise_data["replan_count"] == 0
        assert noise_data["pii_redactions_count"] >= 1
        assert "784-1992-7654321-1" not in str(noise_data)
        noise_rep = noise_data["citizen_reports"][0]
        assert noise_rep["verified"] is False
        assert noise_rep["confidence_score"] < 0.75
        assert noise_rep["status_label"] == "UNVERIFIED_NOISE"
        assert noise_rep["corridor_impacted"] is False
        assert noise_rep["invalidated_edges_count"] == 0

        # 2) Verified DUBAI POLICE EYE report with corroborating obstruction detail + media_ref (>= 0.75):
        eye_resp = client.post(
            "/api/incidents/inc-ec3-dubai/citizen-reports",
            json={
                "coord": [mid_lng, mid_lat],
                "channel_source": "DUBAI POLICE EYE",
                "hazard_type": "debris",
                "media_ref": "eye-cam-ras-al-khor-09",
                "report_text": "Verified crane counterweights & debris blocking Ras Al Khor slip road.",
                "radius_m": 160.0,
                "source_mode": "manual",
            },
            headers=headers,
        )
        assert eye_resp.status_code == 200
        eye_data = eye_resp.json()
        assert eye_data["replan_count"] == 1
        assert eye_data["status"] == "AWAITING_APPROVAL"
        eye_rep = eye_data["citizen_reports"][1]
        assert eye_rep["channel_source"] == "DUBAI POLICE EYE"
        assert eye_rep["hazard_type"] == "debris"
        assert eye_rep["verified"] is True
        assert eye_rep["confidence_score"] >= 0.75
        assert eye_rep["corridor_impacted"] is True
        assert eye_rep["invalidated_edges_count"] >= 1
        assert len(eye_rep["corroborating_signals"]) >= 1

        # 3) Approve -> automatic CorridorClearance emits quantified RTA EC3 metrics + LAC sectors
        app_resp = client.post(
            "/api/incidents/inc-ec3-dubai/hitl",
            json={"decision": "approve", "commander_note": "Authorize bypass + EC3 preemption."},
            headers=headers,
        )
        assert app_resp.status_code == 200
        app_data = app_resp.json()
        assert app_data["status"] == "RESOLVED"
        clr = app_data["corridor_clearance"]
        assert clr is not None
        assert clr["signals_preempted"] > 0
        assert clr["dms_gantries_updated"] > 0
        assert clr["estimated_time_saved_s"] > 0.0
        assert clr["v2x_buffer_radius_m"] == 500
        assert len(clr["escort_dispatch_ref"]) >= 4
        assert "RTA_EC3" in clr["agencies_notified"]
        assert "DUBAI_POLICE_TRAFFIC" in clr["agencies_notified"]
        assert len(clr["lac_sectors"]) >= 2
        assert any(
            row["phase"] == "corridor_clearance_propagated"
            and ("saved" in row["detail"].lower() or "preempt" in row["detail"].lower())
            for row in app_data["operational_timeline"]
        )


def test_generic_phrase_never_creates_fake_unit_and_excludes_unavailable_ambulances(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path,
) -> None:
    """Generic swap directives must exclude unavailable units and pick a real manifest asset."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    db_url = f"sqlite:///{(tmp_path / 'generic_phrase_replan.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    from fastapi.testclient import TestClient
    from backend.app.agents.llm import TacticalPlanDecision, extract_added_resources
    from backend.app.agents.service import reset_incident_orchestrator
    from backend.app.agents.tools import SITE_FLEET_MANIFEST
    from backend.app.db.session import reset_db_engine
    from backend.app.main import create_app
    from backend.app.schemas.protocol import AddedResourceSpec

    directive = "ambulances are not available so please deploy some other available resources"

    # Unit checks: extractor and post-LLM validator both reject vague placeholder phrases
    assert extract_added_resources(directive) == []
    assert extract_added_resources("unit 2 is busy, use another available resource") == []
    concrete = extract_added_resources("deploy 2 extra DCD rescue vans")
    assert len(concrete) == 2

    validated_plan = TacticalPlanDecision(
        selected_unit_id="DCD-4",
        newly_excluded_unit_ids=["DCD-2"],
        added_resources=[
            AddedResourceSpec(
                name="Some Other Available Resources",
                category="rescue",
                mode_capability="ground",
                capacity=6,
                note="fake phrase",
            )
        ],
        avoided_corridors=[],
        allow_aerial=True,
        force_aerial=False,
        allow_staging_contingency=False,
        avoid_keywords=[],
        force_alternate_corridor=True,
        applied_constraint_badges=["Switched Resource"],
        tactical_summary="Switched to DCD Rapid Response Unit 4.",
        safety_rationale="All ground capacities verified.",
    )
    assert validated_plan.added_resources == []

    reset_db_engine()
    reset_incident_orchestrator()
    app = create_app()

    with TestClient(app) as client:
        for idx, site_id in enumerate(["dubai-metro-blue", "mine-crisis"], start=1):
            token = client.post(
                "/api/auth/demo-token",
                json={
                    "role": "COMMANDER",
                    "tenant_id": f"tenant-generic-{idx}",
                    "username": "cmd-generic",
                },
            ).json()["access_token"]
            headers = {"Authorization": f"Bearer {token}"}

            inc_id = f"inc-generic-{site_id}"
            assert (
                client.post(
                    "/api/incidents",
                    json={"site_id": site_id, "incident_id": inc_id},
                    headers=headers,
                ).status_code
                == 201
            )
            assert (
                client.post(f"/api/incidents/{inc_id}/trigger", json={}, headers=headers).status_code
                == 200
            )

            replan_resp = client.post(
                f"/api/incidents/{inc_id}/hitl",
                json={"decision": "reject_replan", "commander_note": directive},
                headers=headers,
            )
            assert replan_resp.status_code == 200
            replan_data = replan_resp.json()

            # Zero fake added units created from vague phrasing
            assert replan_data["added_resources"] == []
            assert not any(
                "other available" in str(u.get("name", "")).lower()
                or str(u.get("unit_id", "")).startswith("CMD-ADD-")
                for u in replan_data["fleet_manifest"]
            )

            # At least 1 unit marked STUCK / excluded (and for mine-crisis both AMB-2 and AMB-1)
            stuck_ids = [
                u["unit_id"] for u in replan_data["fleet_manifest"] if u["status"] == "STUCK"
            ]
            assert len(stuck_ids) >= 1

            # Assigned responder is a real non-excluded asset from SITE_FLEET_MANIFEST
            proposal = replan_data["proposal"]
            chosen_id = proposal["responder_unit_id"]
            chosen_name = proposal["responder_unit_label"]
            canonical_ids = {a["unit_id"] for a in SITE_FLEET_MANIFEST[site_id]}
            assert chosen_id in canonical_ids
            assert chosen_id not in stuck_ids
            assert "other available" not in chosen_name.lower()
            if site_id == "dubai-metro-blue":
                assert chosen_id != "DCD-2"
            else:
                assert chosen_id == "MRS-ALPHA"


def test_explicit_fire_engine_and_extinguisher_dispatch_without_avoid_fire(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verify explicit fire/service requests add & select Fire Engine 1 with zero Avoid: fire tags."""
    from fastapi.testclient import TestClient

    from backend.app.agents.llm import (
        TacticalPlanDecision,
        clean_and_dedupe_constraint_badges,
        extract_added_resources,
        is_non_road_avoid_keyword,
        validate_and_sanitize_llm_output,
    )
    from backend.app.agents.service import reset_incident_orchestrator
    from backend.app.db.session import reset_db_engine
    from backend.app.main import create_app

    # 1. Non-road firefighting filter checks
    assert is_non_road_avoid_keyword("fire") is True
    assert is_non_road_avoid_keyword("fire extinguisher") is True
    assert is_non_road_avoid_keyword("fire engines") is True
    assert is_non_road_avoid_keyword("sheikh zayed road") is False
    assert is_non_road_avoid_keyword("blocked flyover") is False
    assert (
        clean_and_dedupe_constraint_badges(
            ["Avoid: fire", "Avoid: fire extinguisher", "Avoid: East Switchback"]
        )
        == ["Avoid: East Switchback"]
    )

    # 2. Fake-unit guard still returns [] for vague phrasing
    assert (
        extract_added_resources(
            "ambulances unavailable so deploy some other available resources",
            site_id="mine-crisis",
        )
        == []
    )

    # 3. Layer 3 validator rescues LLM substituting HUR-3 and emitting Avoid: fire
    prompt = (
        "site=mine-crisis\n"
        "prior_unit_id=AMB-1\n"
        "prior_unit_label=Ambulance 1 - Backup Trauma\n"
        "prior_route_mode=ground\n"
        "replan_count=1\n"
        "excluded_unit_ids=[]\n"
        "commander_note=deploy fire engines first and next ambulance to the accident zone\n"
    )
    bad_llm_plan = TacticalPlanDecision(
        selected_unit_id="HUR-3",
        newly_excluded_unit_ids=[],
        added_resources=[],
        avoided_corridors=["fire"],
        avoid_keywords=["fire", "fire engines"],
        applied_constraint_badges=["Avoid: fire", "Heavy Recovery"],
        tactical_summary="No fire engines available; using Heavy Utility Recovery Unit 3.",
        safety_rationale="Safe perimeter.",
    )
    fixed = validate_and_sanitize_llm_output(bad_llm_plan, prompt)
    assert any(spec.name == "Fire Engine 1" for spec in fixed.added_resources)
    assert fixed.selected_unit_id == "CMD-ADD-1"
    assert fixed.avoid_keywords == []
    assert fixed.avoided_corridors == []
    assert not any("avoid: fire" in b.lower() for b in fixed.applied_constraint_badges)
    assert "ambulance" in fixed.tactical_summary.lower()
    assert "staged" in fixed.tactical_summary.lower()

    # 4. End-to-end API replan on mine-crisis (both fire engine sequencing & extinguishers)
    db_url = f"sqlite:///{(tmp_path / 'fire_dispatch.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    reset_db_engine()
    reset_incident_orchestrator()
    app = create_app()

    directives = [
        "deploy fire engines first and next ambulance to the accident zone",
        "use the fire extinguishers to the incident so that they can put out the fire before the ambulance",
    ]
    with TestClient(app) as client:
        for idx, note in enumerate(directives, start=1):
            token = client.post(
                "/api/auth/demo-token",
                json={
                    "role": "COMMANDER",
                    "tenant_id": f"tenant-fire-{idx}",
                    "username": "cmd-fire",
                },
            ).json()["access_token"]
            headers = {"Authorization": f"Bearer {token}"}
            inc_id = f"inc-fire-{idx}"
            assert (
                client.post(
                    "/api/incidents",
                    json={"site_id": "mine-crisis", "incident_id": inc_id},
                    headers=headers,
                ).status_code
                == 201
            )
            assert (
                client.post(f"/api/incidents/{inc_id}/trigger", json={}, headers=headers).status_code
                == 200
            )
            resp = client.post(
                f"/api/incidents/{inc_id}/hitl",
                json={"decision": "reject_replan", "commander_note": note},
                headers=headers,
            )
            assert resp.status_code == 200
            data = resp.json()
            assert any(r["name"] == "Fire Engine 1" for r in data["added_resources"])
            assert data["proposal"]["responder_unit_label"] == "Fire Engine 1"
            assert data["proposal"]["responder_unit_id"] == "CMD-ADD-1"
            assert data["proposal"]["responder_unit_id"] != "HUR-3"
            assert not any("fire" in str(c).lower() for c in data["avoided_corridors"])
            badges = data["proposal"]["applied_constraint_badges"]
            assert not any("avoid: fire" in str(b).lower() for b in badges)
            # Sequencing must NOT falsely mark existing ambulances STUCK
            stuck_ids = [u["unit_id"] for u in data["fleet_manifest"] if u["status"] == "STUCK"]
            assert "AMB-1" not in stuck_ids
            assert "AMB-2" not in stuck_ids








