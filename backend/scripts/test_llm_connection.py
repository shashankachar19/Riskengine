"""Standalone 5-second live verification CLI for dual-mode Ollama / Gemini LLM pool.

Usage:
    backend/.venv/Scripts/python.exe -m backend.scripts.test_llm_connection
    backend/.venv/Scripts/python.exe -m backend.scripts.test_llm_connection --provider mock
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from typing import Any

from backend.app.agents.llm import (
    TacticalPlanDecision,
    get_last_llm_telemetry,
    invoke_structured_assessment,
)
from backend.app.agents.tools import build_site_fleet_states
from backend.app.config import LlmProvider, Settings, get_settings

TRICKY_DIRECTIVE = (
    "Ambulances are unavailable on Sheikh Zayed Road, so deploy some other "
    "available resources and avoid the blocked flyover"
)


async def run_llm_connection_check(settings: Settings) -> dict[str, Any]:
    """Run one realistic tactical replan prompt through the configured LLM adapter."""
    site_id = "dubai-metro-blue"
    fleet = build_site_fleet_states(site_id)
    fleet_summary = json.dumps(
        [
            {
                "unit_id": u["unit_id"],
                "name": u["name"],
                "category": u["category"],
                "mode_capability": u["mode_capability"],
            }
            for u in fleet
        ]
    )
    user_prompt = (
        f"site={site_id}\n"
        f"commander_note={TRICKY_DIRECTIVE}\n"
        f"fleet_manifest_json={fleet_summary}\n"
        f"excluded_unit_ids=[]\n"
        f"replan_count=1\n"
    )

    t0 = time.perf_counter()
    decision = await invoke_structured_assessment(
        schema=TacticalPlanDecision,
        system_prompt=(
            "You are RiskEngine's tactical dispatch planner. Select a valid responder "
            "unit from fleet_manifest_json, mark unavailable units/categories, extract "
            "corridors to avoid, and NEVER invent generic placeholder units. "
            "Use object items [{\"name\": \"...\", \"type\": \"...\"}] for added_resources only when "
            "a genuinely NEW external resource is named; otherwise leave added_resources=[]."
        ),
        user_prompt=user_prompt,
        settings=settings,
    )
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    telemetry = get_last_llm_telemetry()

    return {
        "provider": settings.llm_provider,
        "mode_label": settings.llm_mode_label,
        "model_used": telemetry.get("last_model_used"),
        "key_slot": telemetry.get("last_key_slot"),
        "used_fallback": bool(telemetry.get("used_fallback", False)),
        "latency_ms": elapsed_ms,
        "fake_units_blocked": len(decision.added_resources) == 0,
        "decision": decision.model_dump(mode="json"),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Verify live RiskEngine Ollama / Gemini key pool connection."
    )
    parser.add_argument(
        "--provider",
        choices=("ollama", "gemini", "cloud", "mock"),
        default=None,
        help="Optional LLM_PROVIDER override (defaults to active .env / Settings).",
    )
    args = parser.parse_args(argv)
    settings = get_settings()
    if args.provider is not None:
        settings = settings.model_copy(
            update={"llm_provider": args.provider}  # type: ignore[arg-type]
        )

    result = asyncio.run(run_llm_connection_check(settings))
    print(f"Active Provider : {result['provider']} ({result['mode_label']})")
    print(f"Model Used      : {result['model_used']}")
    print(f"Key Slot        : {result['key_slot']}")
    print(f"Used Fallback   : {result['used_fallback']}")
    print(f"Latency (ms)    : {result['latency_ms']}")
    print(f"Fake Units Guard: {'PASS (0 fake units)' if result['fake_units_blocked'] else 'FAIL'}")
    print("Parsed TacticalPlanDecision JSON:")
    print(json.dumps(result["decision"], indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
