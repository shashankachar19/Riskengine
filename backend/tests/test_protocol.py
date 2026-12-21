"""Unit tests for RiskEngine settings config and Pydantic v2 protocol schemas."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from typing import Any

from pydantic import ValidationError
import pytest

from backend.app.config import Settings
from backend.app.schemas.protocol import (
    AddedResourceSpec,
    AgentThoughtEvent,
    DispatchConfirmedEvent,
    FleetUnitState,
    FleetUpdatedEvent,
    HitlDecisionEvent,
    HitlRequiredEvent,
    HealthResponse,
    IncidentResolvedEvent,
    OperationalTimelineEntry,
    PrimaryVsAlternateDelta,
    ProtocolErrorEvent,
    RISK_ENGINE_EVENT_ADAPTER,
    RouteComputedEvent,
    SessionReadyEvent,
    TelemetryBreachEvent,
    ToolCallEvent,
)

FIXED_TS = datetime(2026, 12, 7, 16, 0, 0, tzinfo=timezone.utc)


def _base_fields(incident_id: str = "inc-dubai-01") -> dict[str, Any]:
    """Return common base envelope fields for protocol event fixtures."""
    return {
        "event_id": "evt-1234",
        "incident_id": incident_id,
        "timestamp": FIXED_TS,
    }


def test_settings_parses_single_and_comma_separated_cors_origins(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify NoDecode comma parsing on CORS_ORIGINS and default config values."""
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    monkeypatch.delenv("LLM_PROVIDER", raising=False)
    default_settings = Settings(_env_file=None)
    assert default_settings.app_version == "0.1.0"
    assert default_settings.llm_provider == "ollama"
    assert default_settings.cors_origins == [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]

    monkeypatch.setenv(
        "CORS_ORIGINS",
        "http://localhost:5173, https://riskengine.example.com",
    )
    monkeypatch.setenv("LLM_PROVIDER", "cloud")
    multi_settings = Settings(_env_file=None)
    assert multi_settings.llm_provider == "cloud"
    assert multi_settings.cors_origins == [
        "http://localhost:5173",
        "https://riskengine.example.com",
    ]


def test_settings_supports_mock_and_cloud_endpoint_fields(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify mock LLM mode and cloud endpoint env vars parse cleanly."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    monkeypatch.setenv("CLOUD_API_BASE_URL", "https://api.example.com/v1")
    monkeypatch.setenv("CLOUD_API_KEY", "sk-test-123")
    monkeypatch.setenv("CLOUD_MODEL", "gpt-4o-mini")

    cfg = Settings(_env_file=None)
    assert cfg.llm_provider == "mock"
    assert cfg.cloud_api_base_url == "https://api.example.com/v1"
    assert cfg.cloud_api_key == "sk-test-123"
    assert cfg.cloud_model == "gpt-4o-mini"


def test_settings_rejects_invalid_llm_provider(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reject unknown LLM provider names."""
    monkeypatch.setenv("LLM_PROVIDER", "invalid-provider")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


@pytest.mark.parametrize(
    ("event_model", "expected_type"),
    [
        (
            SessionReadyEvent(
                **_base_fields(),
                scenario_id="dubai-metro",
                protocol_version="1.0.0",
                llm_provider="ollama",
                message="Session active",
            ),
            "SESSION_READY",
        ),
        (
            TelemetryBreachEvent(
                **_base_fields(),
                sensor_id="PIEZO-108",
                metric_name="hydrostatic_pressure",
                reading_value=18.6,
                unit="bar",
                threshold_value=12.0,
                severity="critical",
                sector_id="S4",
                exposed_workers_count=19,
            ),
            "TELEMETRY_BREACH",
        ),
        (
            AgentThoughtEvent(
                **_base_fields(),
                agent_name="RouteNavigator",
                step="graph_recompute",
                summary="Primary road severed; evaluating bypass graph edges.",
            ),
            "AGENT_THOUGHT",
        ),
        (
            ToolCallEvent(
                **_base_fields(),
                agent_name="RouteNavigator",
                tool_name="compute_weighted_astar_route",
                args_summary="origin=HQ, target=S4",
                result_summary="Found bypass path (4.2 km)",
                latency_ms=14.5,
            ),
            "TOOL_CALL",
        ),
        (
            RouteComputedEvent(
                **_base_fields(),
                route_id="route-blue-alt",
                route_label="AL KHAIL BYPASS",
                coordinates=[(55.2708, 25.2048), (55.2801, 25.2112)],
                distance_km=4.2,
                eta_seconds=210.0,
                mode="ground",
                blocked_edges_count=2,
            ),
            "ROUTE_COMPUTED",
        ),
        (
            HitlRequiredEvent(
                **_base_fields(),
                protocol_code="HITL-409",
                proposal_summary="Reroute Rescue Unit 2 via Al Khail Bypass.",
                primary_vs_alternate_delta=PrimaryVsAlternateDelta(
                    primary_status="SEVERED",
                    alternate_route_label="AL KHAIL BYPASS",
                    distance_delta_km=1.4,
                    eta_delta_seconds=65.0,
                    safety_notes="Clear of sinkhole exclusion perimeter.",
                ),
            ),
            "HITL_REQUIRED",
        ),
        (
            HitlDecisionEvent(
                **_base_fields(),
                decision="approve",
                commander_note="Verified UAV perimeter clear.",
            ),
            "HITL_DECISION",
        ),
        (
            DispatchConfirmedEvent(
                **_base_fields(),
                unit_id="TRU-2",
                unit_label="Tunnel Rescue Unit 2",
                route_id="route-blue-alt",
                authorized_by="COMMANDER",
            ),
            "DISPATCH_CONFIRMED",
        ),
        (
            IncidentResolvedEvent(
                **_base_fields(),
                response_time_s=18.4,
                replan_latency_s=1.8,
                tool_calls_count=6,
                audit_id="AUD-DUBAI-001",
                workers_accounted=64,
                casualties=0,
            ),
            "INCIDENT_RESOLVED",
        ),
        (
            ProtocolErrorEvent(
                **_base_fields(),
                code="SCHEMA_VALIDATION_ERROR",
                message="Invalid JSON event frame.",
                recoverable=True,
                details="Unexpected field 'foo'",
            ),
            "ERROR",
        ),
        (
            FleetUpdatedEvent(
                **_base_fields(),
                fleet_manifest=[
                    FleetUnitState(
                        unit_id="DCD-2",
                        name="DCD Tunnel Rescue Unit 2",
                        category="medical",
                        mode_capability="ground",
                        status="STUCK",
                        capacity=6,
                        equipment=["Hyperbaric Triage Kit"],
                        base_location="Al Ras Khor DCD Station",
                        added_by_commander=False,
                        reason="Marked stuck by commander",
                    ),
                    FleetUnitState(
                        unit_id="ADD-1",
                        name="Mutual-Aid Rescue Bus 1",
                        category="rescue",
                        mode_capability="ground",
                        status="NEWLY_DEPLOYED",
                        capacity=18,
                        equipment=["Commander Deployed Mutual Aid"],
                        base_location="Staging Sector",
                        added_by_commander=True,
                        reason="Requested via HITL directive",
                    ),
                ],
                excluded_unit_ids=["DCD-2"],
                added_resources=[
                    AddedResourceSpec(
                        name="Mutual-Aid Rescue Bus 1",
                        category="rescue",
                        mode_capability="ground",
                        capacity=18,
                        note="Commander requested backup",
                    )
                ],
                avoided_corridors=["ras al khor"],
            ),
            "FLEET_UPDATED",
        ),
    ],
)
def test_all_eleven_protocol_events_round_trip_json_parity(
    event_model: Any,
    expected_type: str,
) -> None:
    """Validate all 10 event schemas round-trip via TypeAdapter JSON."""
    serialized_dict = event_model.model_dump(mode="json")
    assert serialized_dict["type"] == expected_type
    assert serialized_dict["incident_id"] == "inc-dubai-01"
    assert isinstance(serialized_dict["timestamp"], str)

    raw_json = json.dumps(serialized_dict)
    parsed = RISK_ENGINE_EVENT_ADAPTER.validate_json(raw_json)
    assert type(parsed) is type(event_model)
    assert parsed.model_dump(mode="json") == serialized_dict


@pytest.mark.parametrize(
    "agent_name",
    [
        "Perception",
        "RiskAnalyst",
        "CitizenIntel",
        "RouteNavigator",
        "CorridorClearance",
        "FleetDispatcher",
        "AuditSafety",
    ],
)
def test_agent_thought_accepts_all_canonical_agents(
    agent_name: str,
) -> None:
    """Ensure all 7 multi-agent role names validate in AGENT_THOUGHT."""
    event = AgentThoughtEvent(
        **_base_fields(),
        agent_name=agent_name,  # type: ignore[arg-type]
        step="verify",
        summary="Agent nominal.",
    )
    assert event.agent_name == agent_name


def test_hitl_required_enforces_hitl_409_protocol_code() -> None:
    """Reject any HITL_REQUIRED event whose protocol_code is not HITL-409."""
    with pytest.raises(ValidationError):
        HitlRequiredEvent(
            **_base_fields(),
            protocol_code="HITL-999",  # type: ignore[arg-type]
            proposal_summary="Invalid protocol code test.",
            primary_vs_alternate_delta=PrimaryVsAlternateDelta(
                primary_status="SEVERED",
                alternate_route_label="BYPASS",
                distance_delta_km=1.0,
                eta_delta_seconds=30.0,
                safety_notes="N/A",
            ),
        )


def test_hitl_decision_supports_reject_replan_and_blocks_unknown() -> None:
    """Validate approve/reject_replan decisions and reject invalid literals."""
    rejected = HitlDecisionEvent(
        **_base_fields(),
        decision="reject_replan",
        commander_note="Bypass passes unstable embankment; avoid Sector S2.",
    )
    assert rejected.decision == "reject_replan"

    with pytest.raises(ValidationError):
        HitlDecisionEvent(
            **_base_fields(),
            decision="cancel_all",  # type: ignore[arg-type]
            commander_note="Invalid choice",
        )


def test_route_computed_validates_geojson_lng_lat_bounds() -> None:
    """Reject coordinates outside GeoJSON [lng, lat] bounds ([-180..180], [-90..90])."""
    with pytest.raises(ValidationError):
        RouteComputedEvent(
            **_base_fields(),
            route_id="bad-route",
            route_label="BAD",
            coordinates=[(25.2048, 95.5)],  # invalid lat > 90
            distance_km=1.0,
            eta_seconds=10.0,
            mode="ground",
            blocked_edges_count=0,
        )

    with pytest.raises(ValidationError):
        RouteComputedEvent(
            **_base_fields(),
            route_id="bad-route-2",
            route_label="BAD",
            coordinates=[(185.0, 25.0)],  # invalid lng > 180
            distance_km=1.0,
            eta_seconds=10.0,
            mode="aerial",
            blocked_edges_count=0,
        )


def test_discriminated_union_rejects_unknown_event_type_or_extra_fields() -> None:
    """Reject unregistered event types and unknown top-level keys."""
    with pytest.raises(ValidationError):
        RISK_ENGINE_EVENT_ADAPTER.validate_python(
            {**_base_fields(), "type": "UNKNOWN_EVENT"}
        )

    with pytest.raises(ValidationError):
        RISK_ENGINE_EVENT_ADAPTER.validate_python(
            {
                **_base_fields(),
                "type": "HITL_DECISION",
                "decision": "approve",
                "commander_note": "ok",
                "unexpected_extra": 123,
            }
        )


def test_health_response_model() -> None:
    """Verify HealthResponse fields and serialization."""
    resp = HealthResponse(status="ok", version="0.1.0", llm_provider="ollama")
    assert resp.model_dump() == {
        "status": "ok",
        "version": "0.1.0",
        "llm_provider": "ollama",
    }
    mock_resp = HealthResponse(status="ok", version="0.1.0", llm_provider="mock")
    assert mock_resp.llm_provider == "mock"


def test_operational_timeline_entry_separates_ai_compute_and_field_ops() -> None:
    """Validate Dual-Clock timeline entries enforce source discriminator and non-negative metrics."""
    ai_entry = OperationalTimelineEntry(
        phase="ai_route_solve",
        offset_seconds=1.2,
        label="AI Fleet & Route Optimization",
        detail="Solved Festival City bypass cleanly.",
        source="AI_COMPUTE",
        measured_ai_ms=14.8,
    )
    field_entry = OperationalTimelineEntry(
        phase="field_arrival",
        offset_seconds=665.0,
        label="On-Site Arrival",
        detail="Unit reached Sector 4 entrance.",
        source="FIELD_OPS",
    )
    assert ai_entry.source == "AI_COMPUTE"
    assert ai_entry.measured_ai_ms == 14.8
    assert field_entry.source == "FIELD_OPS"
    assert field_entry.measured_ai_ms is None

    with pytest.raises(ValidationError):
        OperationalTimelineEntry(
            phase="bad",
            offset_seconds=-1.0,
            label="Bad",
            detail="Negative offset must fail.",
            source="FIELD_OPS",
        )


def test_citizen_report_and_corridor_clearance_events_round_trip_and_rest_schema() -> None:
    """Validate protocol events #12 & #13 and CitizenReportRequest strict schema."""
    from backend.app.schemas.incidents import CitizenReportRequest
    from backend.app.schemas.protocol import (
        CitizenReportIngestedEvent,
        CitizenReportRecord,
        ClearanceChannelDispatch,
        CorridorClearanceDispatchedEvent,
        CorridorClearanceRecord,
        LacSectorSpec,
    )

    req = CitizenReportRequest(
        coord=(55.378, 25.192),
        report_text="Two-lane tanker spill blocking Creek ramp.",
        channel_source="RTA MADINATI",
        reporter_contact="+971505551234",
        radius_m=125.0,
        source_mode="manual",
    )
    assert req.coord == (55.378, 25.192)

    report = CitizenReportRecord(
        report_id="CR-DUBAI-01",
        site_id="dubai-metro-blue",
        channel_source="RTA MADINATI",
        source_mode="manual",
        coord=(55.378, 25.192),
        snapped_coord=(55.3782, 25.1921),
        radius_m=125.0,
        sanitized_report="Two-lane tanker spill blocking Creek ramp.",
        reporter_contact_redacted=True,
        pii_redactions_count=1,
        corridor_impacted=True,
        distance_to_route_m=14.2,
        invalidated_edges_count=2,
        impacted_road_names=["Ras Al Khor Rd"],
        status_label="CORRIDOR IMPACTED",
        reported_at="2026-12-09T14:32:00Z",
    )
    cr_event = CitizenReportIngestedEvent(
        **_base_fields(),
        report=report,
    )
    cr_json = cr_event.model_dump(mode="json")
    assert cr_json["type"] == "CITIZEN_REPORT_INGESTED"
    parsed_cr = RISK_ENGINE_EVENT_ADAPTER.validate_json(json.dumps(cr_json))
    assert isinstance(parsed_cr, CitizenReportIngestedEvent)

    sector = LacSectorSpec(
        sector_id="SEC-1",
        lac_code="LAC-4242-01",
        cell_id="CELL-4242-101",
        sector_name="Festival City Connector",
        center_coord=(55.365, 25.205),
        radius_m=550.0,
        junction_coord=(55.371, 25.198),
    )
    channel = ClearanceChannelDispatch(
        channel_id="RTA_ITS",
        agency="RTA ITS Traffic Control",
        protocol="Green-Wave Preemption",
        target_scope="2 signalized junctions",
        message="Priority emergency corridor green phase locked.",
        status="DISPATCHED",
    )
    clearance_record = CorridorClearanceRecord(
        clearance_id="CLR-DUBAI-01",
        site_id="dubai-metro-blue",
        authority="RTA / Dubai Civil Defence (DCD)",
        responder_unit="DCD Tunnel Rescue Unit 2",
        route_id="ground-bypass-dubai-metro-blue",
        lac_sectors=[sector],
        clearance_channels=[channel],
        signal_preemptions_count=1,
        summary="Propagated LAC + RTA ITS clearance along 11.4 km bypass.",
        dispatched_at="2026-12-09T14:33:00Z",
    )
    clr_event = CorridorClearanceDispatchedEvent(
        **_base_fields(),
        clearance=clearance_record,
    )
    clr_json = clr_event.model_dump(mode="json")
    assert clr_json["type"] == "CORRIDOR_CLEARANCE_DISPATCHED"
    parsed_clr = RISK_ENGINE_EVENT_ADAPTER.validate_json(json.dumps(clr_json))
    assert isinstance(parsed_clr, CorridorClearanceDispatchedEvent)


def test_citizen_and_clearance_new_verification_and_rta_ec3_fields() -> None:
    """Validate confidence verification, hazard_type, media_ref, and RTA EC3 metrics round-trip."""
    from backend.app.schemas.incidents import CitizenReportRequest
    from backend.app.schemas.protocol import (
        CitizenReportRecord,
        CorridorClearanceRecord,
    )

    req = CitizenReportRequest(
        coord=(55.378, 25.192),
        report_text="Verified construction debris across Ras Al Khor ramp.",
        channel_source="DUBAI POLICE EYE",
        hazard_type="debris",
        media_ref="eye-clip-9910",
    )
    assert req.hazard_type == "debris"
    assert req.media_ref == "eye-clip-9910"

    rep = CitizenReportRecord(
        report_id="CR-EYE-01",
        site_id="dubai-metro-blue",
        channel_source="DUBAI POLICE EYE",
        source_mode="manual",
        coord=(55.378, 25.192),
        snapped_coord=(55.3781, 25.1921),
        radius_m=120.0,
        sanitized_report="Construction debris across Ras Al Khor ramp.",
        reporter_contact_redacted=False,
        pii_redactions_count=0,
        corridor_impacted=False,
        distance_to_route_m=18.0,
        invalidated_edges_count=0,
        impacted_road_names=[],
        status_label="UNVERIFIED_NOISE",
        reported_at="2026-12-10T06:00:00Z",
        hazard_type="structural_crack",
        media_ref=None,
        verified=False,
        confidence_score=0.58,
        corroborating_signals=["On-Graph Road Snap"],
    )
    assert rep.verified is False
    assert rep.confidence_score == 0.58
    assert rep.hazard_type == "structural_crack"

    clr = CorridorClearanceRecord(
        clearance_id="CLR-DXB-99",
        site_id="dubai-metro-blue",
        authority="RTA / Dubai Civil Defence (DCD)",
        responder_unit="DCD Tunnel Rescue Unit 2",
        route_id="ground-bypass-dubai-metro-blue",
        lac_sectors=[],
        clearance_channels=[],
        signal_preemptions_count=12,
        signals_preempted=12,
        dms_gantries_updated=5,
        estimated_time_saved_s=214.0,
        v2x_buffer_radius_m=500,
        escort_dispatch_ref="ESC-DXB-99",
        agencies_notified=["RTA_EC3", "DUBAI_POLICE_TRAFFIC", "DUBAI_CIVIL_DEFENCE", "DCAS"],
        summary="RTA EC3 green-wave clearance across 12 junctions.",
        dispatched_at="2026-12-10T06:01:00Z",
    )
    assert clr.signals_preempted == 12
    assert clr.dms_gantries_updated == 5
    assert clr.estimated_time_saved_s == 214.0
    assert clr.v2x_buffer_radius_m == 500
    assert "RTA_EC3" in clr.agencies_notified

