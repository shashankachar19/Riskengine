"""API and WebSocket integration tests for the RiskEngine FastAPI skeleton."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.schemas.protocol import RISK_ENGINE_EVENT_ADAPTER
from backend.app.security.auth import create_access_token


def test_health_endpoint_returns_status_version_and_llm_provider() -> None:
    """Verify GET /api/health returns valid HealthResponse and CORS headers."""
    client = TestClient(app)
    response = client.get(
        "/api/health",
        headers={"Origin": "http://localhost:5173"},
    )
    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:5173"

    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["version"] == "0.1.0"
    assert payload["llm_provider"] in ("ollama", "gemini", "cloud", "mock")


def test_cors_blocks_unlisted_origin() -> None:
    """Verify CORS does not echo unauthorized origins."""
    client = TestClient(app)
    response = client.get(
        "/api/health",
        headers={"Origin": "https://untrusted.example.com"},
    )
    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") is None


def test_websocket_emits_session_ready_and_echoes_validated_events() -> None:
    """Verify WS /ws/incidents/{incident_id} handshake and schema validation."""
    token = create_access_token(
        sub="cmd-main-ws",
        tenant_id="tenant-main",
        role="COMMANDER",
    )
    client = TestClient(app)
    with client.websocket_connect(
        f"/ws/incidents/inc-dubai-blue-01?token={token}"
    ) as websocket:
        handshake_raw = websocket.receive_json()
        handshake = RISK_ENGINE_EVENT_ADAPTER.validate_python(handshake_raw)
        assert handshake.type == "SESSION_READY"
        assert handshake.incident_id == "inc-dubai-blue-01"
        assert handshake.protocol_version == "1.0.0"

        ts_iso = datetime(2026, 12, 7, 17, 0, 0, tzinfo=timezone.utc).isoformat()
        inbound_breach = {
            "type": "TELEMETRY_BREACH",
            "event_id": "evt-ws-01",
            "incident_id": "inc-dubai-blue-01",
            "timestamp": ts_iso,
            "sensor_id": "PIEZO-DUBAI-07",
            "metric_name": "groundwater_ingress",
            "reading_value": 16.2,
            "unit": "bar",
            "threshold_value": 12.0,
            "severity": "critical",
            "sector_id": "TBM-CH-4",
            "exposed_workers_count": 14,
        }
        websocket.send_json(inbound_breach)
        echoed_raw = websocket.receive_json()
        echoed = RISK_ENGINE_EVENT_ADAPTER.validate_python(echoed_raw)
        assert echoed.type == "TELEMETRY_BREACH"
        assert echoed.sensor_id == "PIEZO-DUBAI-07"
        assert echoed.exposed_workers_count == 14


def test_websocket_returns_structured_error_on_malformed_json_and_bad_schema() -> None:
    """Ensure malformed JSON and schema errors return ERROR frames cleanly."""
    token = create_access_token(
        sub="cmd-main-err",
        tenant_id="tenant-main",
        role="COMMANDER",
    )
    client = TestClient(app)
    with client.websocket_connect(
        f"/ws/incidents/inc-err-01?token={token}"
    ) as websocket:
        _handshake = websocket.receive_json()

        # 1. Malformed JSON text -> INVALID_JSON ERROR frame
        websocket.send_text("{not-valid-json")
        err_json_raw = websocket.receive_json()
        err_json = RISK_ENGINE_EVENT_ADAPTER.validate_python(err_json_raw)
        assert err_json.type == "ERROR"
        assert err_json.incident_id == "inc-err-01"
        assert err_json.code == "INVALID_JSON"
        assert err_json.recoverable is True

        # 2. Invalid schema payload -> SCHEMA_VALIDATION_ERROR ERROR frame
        websocket.send_json(
            {
                "type": "AGENT_THOUGHT",
                "event_id": "evt-bad-01",
                "incident_id": "inc-err-01",
                "timestamp": "2026-12-07T17:01:00Z",
                "agent_name": "UnauthorizedAgent",
                "step": "bad",
                "summary": "Should fail validation cleanly.",
            }
        )
        err_schema_raw = websocket.receive_json()
        err_schema = RISK_ENGINE_EVENT_ADAPTER.validate_python(err_schema_raw)
        assert err_schema.type == "ERROR"
        assert err_schema.incident_id == "inc-err-01"
        assert err_schema.code == "SCHEMA_VALIDATION_ERROR"
        assert err_schema.recoverable is True

        # 3. Socket remains healthy for subsequent valid events
        websocket.send_json(
            {
                "type": "HITL_DECISION",
                "event_id": "evt-ok-02",
                "incident_id": "inc-err-01",
                "timestamp": "2026-12-07T17:01:05Z",
                "decision": "reject_replan",
                "commander_note": "Avoid congested surface arterial.",
            }
        )
        valid_echo = RISK_ENGINE_EVENT_ADAPTER.validate_python(
            websocket.receive_json()
        )
        assert valid_echo.type == "HITL_DECISION"
        assert valid_echo.decision == "reject_replan"
