r"""Standalone CLI smoke script verifying live local Ollama + HITL-409 flow.

Run manually from PowerShell when Ollama is running locally (never collected
by pytest):
    backend\.venv\Scripts\python -m backend.scripts.test_live_ollama --site dubai-metro-blue
"""

from __future__ import annotations

import argparse
import os
import sys

from fastapi.testclient import TestClient

from backend.app.agents.service import reset_incident_orchestrator
from backend.app.config import get_settings
from backend.app.db.session import reset_db_engine
from backend.app.main import create_app


def run_ollama_smoke_check(
    site_id: str,
    model: str,
    base_url: str,
    tenant_id: str = "tenant-smoke",
) -> int:
    """Exercise live Ollama ChatOpenAI + DB persistence + RBAC + HITL resume."""
    os.environ["LLM_PROVIDER"] = "ollama"
    os.environ["OLLAMA_MODEL"] = model
    os.environ["OLLAMA_BASE_URL"] = base_url
    os.environ.setdefault("ENABLE_DEMO_AUTH", "true")

    reset_db_engine()
    reset_incident_orchestrator()
    app = create_app()

    print(
        f"[Ollama Smoke] site={site_id}, model={model}, base_url={base_url}, "
        f"tenant={tenant_id}",
        flush=True,
    )

    try:
        with TestClient(app) as client:
            tok_resp = client.post(
                "/api/auth/demo-token",
                json={
                    "role": "COMMANDER",
                    "tenant_id": tenant_id,
                    "username": "smoke-commander",
                },
            )
            tok_resp.raise_for_status()
            headers = {
                "Authorization": f"Bearer {tok_resp.json()['access_token']}"
            }

            created = client.post(
                "/api/incidents",
                json={"site_id": site_id},
                headers=headers,
            )
            created.raise_for_status()
            incident = created.json()
            incident_id = incident["incident_id"]
            print(
                f"1. Initialized incident {incident_id}: primary route "
                f"{incident['primary_route']['distance_km']} km "
                f"({incident['primary_route']['eta_seconds']}s)",
                flush=True,
            )

            triggered = client.post(
                f"/api/incidents/{incident_id}/trigger",
                json={},
                headers=headers,
            )
            triggered.raise_for_status()
            paused = triggered.json()
            print(
                f"2. Paused at {paused['status']} | Proposal: "
                f"{paused['proposal']['proposal_summary']}",
                flush=True,
            )

            rejected = client.post(
                f"/api/incidents/{incident_id}/hitl",
                json={
                    "decision": "reject_replan",
                    "commander_note": (
                        "Avoid alternate midpoint junction; expand perimeter."
                    ),
                },
                headers=headers,
            )
            rejected.raise_for_status()
            replanned = rejected.json()
            print(
                f"3. Reject & replan cycle={replanned['replan_count']} | "
                f"Revised route: {replanned['alternate_route']['route_label']} "
                f"({replanned['alternate_route']['distance_km']} km)",
                flush=True,
            )

            approved = client.post(
                f"/api/incidents/{incident_id}/hitl",
                json={
                    "decision": "approve",
                    "commander_note": "Smoke check authorized dispatch.",
                },
                headers=headers,
            )
            approved.raise_for_status()
            resolved = approved.json()
            audit = client.get(
                f"/api/incidents/{incident_id}/audit",
                headers=headers,
            )
            audit.raise_for_status()
            audit_data = audit.json()
            print(
                f"4. Resolved status={resolved['status']} | "
                f"audit_id={resolved['audit_id']} | "
                f"traces={len(audit_data['agent_tool_traces'])} | "
                f"pii_redactions={audit_data['pii_redactions_count']}",
                flush=True,
            )
    except Exception as exc:
        print(
            f"[Ollama Smoke ERROR] {type(exc).__name__}: {exc}\n"
            f"Ensure Ollama is running (`ollama serve`) and model `{model}` "
            "is pulled.",
            file=sys.stderr,
        )
        return 1

    return 0


def main() -> int:
    """Parse CLI arguments cleanly respecting active OLLAMA_MODEL settings."""
    settings = get_settings()
    parser = argparse.ArgumentParser(
        description="Verify live RiskEngine LangGraph + Ollama + HITL-409 flow."
    )
    parser.add_argument(
        "--site",
        default="dubai-metro-blue",
        help="Configured site_id (default: dubai-metro-blue).",
    )
    parser.add_argument(
        "--model",
        default=settings.ollama_model,
        help=f"Ollama model name (default from env/settings: {settings.ollama_model}).",
    )
    parser.add_argument(
        "--base-url",
        default=settings.ollama_base_url,
        help=f"Ollama server base URL (default: {settings.ollama_base_url}).",
    )
    parser.add_argument(
        "--tenant",
        default="tenant-smoke",
        help="Tenant ID for demo token auth (default: tenant-smoke).",
    )
    args = parser.parse_args()
    return run_ollama_smoke_check(
        site_id=args.site,
        model=args.model,
        base_url=args.base_url,
        tenant_id=args.tenant,
    )


if __name__ == "__main__":
    raise SystemExit(main())
