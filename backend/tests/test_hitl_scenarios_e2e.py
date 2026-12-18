"""End-to-end backend verification that all 3 scenarios pause at HITL-409 Approve / Reject & Replan."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient
import pytest

from backend.app.agents.service import reset_incident_orchestrator
from backend.app.db.session import reset_db_engine
from backend.app.main import create_app


@pytest.mark.parametrize(
    ("site_id", "directive"),
    [
        ("dubai-metro-blue", "Exclude DCD-2 and avoid blocked arterial flyover."),
        ("mine-crisis", "Exclude AMB-2 and reroute via East Switchback bench."),
        ("flood-response", "Use staging extraction workaround without helicopter."),
    ],
)
def test_all_three_scenarios_pause_at_hitl_409_approve_and_reject_replan(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    site_id: str,
    directive: str,
) -> None:
    """Default COMMANDER workflow pauses at HITL-409 and executes Reject & Replan + Approve."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    monkeypatch.setenv(
        "DATABASE_URL",
        f"sqlite:///{(tmp_path / f'{site_id}.db').as_posix()}",
    )

    reset_db_engine()
    reset_incident_orchestrator()
    app = create_app()

    with TestClient(app) as client:
        token_resp = client.post(
            "/api/auth/demo-token",
            json={
                "role": "COMMANDER",
                "tenant_id": "tenant-riskengine-live",
                "username": "commander-demo",
            },
        )
        assert token_resp.status_code == 200
        headers = {"Authorization": f"Bearer {token_resp.json()['access_token']}"}

        created = client.post(
            "/api/incidents",
            json={"site_id": site_id},
            headers=headers,
        )
        assert created.status_code == 201
        incident_id = created.json()["incident_id"]
        assert created.json()["status"] == "OPERATIONAL"

        triggered = client.post(
            f"/api/incidents/{incident_id}/trigger",
            json={"blocked_points": []},
            headers=headers,
        )
        assert triggered.status_code == 200
        trig_data = triggered.json()
        assert trig_data["status"] == "AWAITING_APPROVAL"
        assert trig_data["replan_count"] == 0
        assert trig_data["proposal"] is not None
        assert trig_data["proposal"]["protocol_code"] == "HITL-409"
        assert trig_data["alternate_route"] is not None

        replanned = client.post(
            f"/api/incidents/{incident_id}/hitl",
            json={
                "decision": "reject_replan",
                "commander_note": directive,
            },
            headers=headers,
        )
        assert replanned.status_code == 200
        rep_data = replanned.json()
        assert rep_data["status"] == "AWAITING_APPROVAL"
        assert rep_data["replan_count"] == 1
        assert rep_data["proposal"] is not None
        assert rep_data["proposal"]["protocol_code"] == "HITL-409"

        approved = client.post(
            f"/api/incidents/{incident_id}/hitl",
            json={
                "decision": "approve",
                "commander_note": "Commander authorized HITL-409 override.",
            },
            headers=headers,
        )
        assert approved.status_code == 200
        app_data = approved.json()
        assert app_data["status"] == "RESOLVED"
        assert app_data["corridor_clearance"] is not None
        assert app_data["audit_id"] is not None
