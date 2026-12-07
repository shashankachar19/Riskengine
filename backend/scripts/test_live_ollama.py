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
from backend.app.main import create_app


def run_ollama_smoke_check(site_id: str, model: str, base_url: str) -> int:
    """Exercise live Ollama ChatOpenAI + real .graphml routing + HITL resume."""
    os.environ["LLM_PROVIDER"] = "ollama"
    os.environ["OLLAMA_MODEL"] = model
    os.environ["OLLAMA_BASE_URL"] = base_url

    reset_incident_orchestrator()
    app = create_app()

    print(
        f"[Ollama Smoke] site={site_id}, model={model}, base_url={base_url}",
        flush=True,
    )

    try:
        with TestClient(app) as client:
            created = client.post("/api/incidents", json={"site_id": site_id})
            created.raise_for_status()
            incident = created.json()
            incident_id = incident["incident_id"]
            print(
                f"1. Initialized incident {incident_id}: primary route "
                f"{incident['primary_route']['distance_km']} km "
                f"({incident['primary_route']['eta_seconds']}s)",
                flush=True,
            )

            triggered = client.post(f"/api/incidents/{incident_id}/trigger", json={})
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
            )
            approved.raise_for_status()
            resolved = approved.json()
            print(
                f"4. Resolved status={resolved['status']} | "
                f"audit_id={resolved['audit_id']} | "
                f"resolution={resolved['resolution']}",
                flush=True,
            )
    except Exception as exc:
        print(
            f"[Ollama Smoke ERROR] {type(exc).__name__}: {exc}\n"
            f"Ensure Ollama is running (`ollama serve`) and model `{model}` "
            "is pulled (`ollama pull qwen2.5:7b-instruct`).",
            file=sys.stderr,
        )
        return 1

    return 0


def main() -> int:
    """Parse CLI arguments and run the live Ollama smoke check."""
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
        default="qwen2.5:7b-instruct",
        help="Ollama model name (default: qwen2.5:7b-instruct).",
    )
    parser.add_argument(
        "--base-url",
        default="http://localhost:11434",
        help="Ollama server base URL (default: http://localhost:11434).",
    )
    args = parser.parse_args()
    return run_ollama_smoke_check(
        site_id=args.site,
        model=args.model,
        base_url=args.base_url,
    )


if __name__ == "__main__":
    raise SystemExit(main())
