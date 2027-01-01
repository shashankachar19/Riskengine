"""Replay the warehouse demo against the real app in an isolated temporary DB.

Run from the checkout root with python -m backend.evals.warehouse_demo.
Pass --live to require model decisions or --fallback to verify missing credentials
without sending any traffic. No flags uses the explicit rules-only provider.
"""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter
from unittest.mock import patch


def replay(live=False, fallback=False):
    from fastapi.testclient import TestClient
    from backend.app.db.session import reset_db_engine
    from backend.app.main import create_app
    from backend.app.config import get_settings

    results = []
    with TemporaryDirectory() as tmp, patch.dict(os.environ):
        os.environ["DATABASE_URL"] = f"sqlite:///{Path(tmp).as_posix()}/run.db"
        if fallback:
            os.environ.update(LLM_PROVIDER="gemini", GEMINI_API_KEYS="", GEMINI_API_KEY="", CLOUD_API_KEY="")
        elif not live:
            os.environ["LLM_PROVIDER"] = "mock"
        os.environ["ENABLE_DEMO_AUTH"] = "true"
        if fallback and get_settings().resolve_gemini_api_keys():
            raise RuntimeError("Fallback check expected no provider credentials.")
        reset_db_engine()
        with TestClient(create_app()) as client:
            token = client.post("/api/auth/demo-token", json={
                "tenant_id": "demo-synthetic", "role": "COMMANDER", "username": "demo-commander"
            }).json()["access_token"]
            headers = {"Authorization": "Bearer " + token, "Accept": "application/x-ndjson"}
            response = client.post("/api/warehouse/runs", headers=headers)
            response.raise_for_status()
            run = response.json()
            path = "/api/warehouse/runs/" + run["id"]

            def command(action, **kwargs):
                start = perf_counter()
                events = []
                with client.stream("POST", path, headers=headers, json={
                    "revision": run["revision"], "action": action, **kwargs,
                }) as response:
                    response.raise_for_status()
                    events = [json.loads(line) for line in response.iter_lines() if line]
                assert events[-1]["type"] == "result", events[-1].get("status")
                saved = events[-1]["run"]
                trace = [event["stage"] for event in events[:-1]]
                assert trace == saved["timeline"][-1]["agents"]
                assert bool(saved["tasks"]) == (action == "approve")
                data = {"command": action, "wall_ms": round((perf_counter()-start)*1000),
                        "stages": [{key: item[key] for key in ("agent", "action", "source", "model", "reason", "ms")
                                    if key in item} for item in trace]}
                results.append(data)
                print(action, data["wall_ms"], "ms", flush=True)
                for item in data["stages"]:
                    if item["source"] != "tool":
                        print(" ", item["agent"], item["source"], item.get("model") or item.get("reason"),
                              item["action"], flush=True)
                return saved

            run = command("investigate")
            stock = run["stock"]
            assert stock["remaining"] == stock["adjusted"] - stock["counted"]
            assert stock["held"] + stock["outside_hold"] == stock["counted"]
            run = command("incident")
            case = run["incident"]
            assert case["value"] == sum(item["remaining"] * item["unit_cost"] for item in case["stock"])
            assert case["uncovered"] == max(0, case["demand"] - sum(case["allocation"].values()))
            query = {"run_id": run["id"], "revision": run["revision"]}
            evidence = client.post("/api/warehouse/interpret", headers=headers,
                                   json={**query, "text": "Prepare insurance evidence"}).json()
            assert evidence["provider"] == "records" and f"AED {case['value']:,}" in evidence["answer"]
            site = next(iter(case["caps"]))
            slots = case["caps"][site] // 2
            preview = client.post("/api/warehouse/interpret", headers=headers,
                                  json={**query, "text": f"Limit {site} to {slots}"}).json()
            assert preview["site"] == site and preview["slots"] == slots
            print("Capacity preview", preview["provider"], preview.get("model") or preview.get("reason", ""))
            old = run["revision"]
            caps = {**case["caps"], site: slots}
            run = command("replan", capacities=caps)
            assert run["incident"]["uncovered"] == max(0, case["demand"] - sum(run["incident"]["allocation"].values()))
            assert client.post(path, headers=headers, json={"revision": old, "action": "approve"}).status_code == 409
            run = command("approve")
            assert run["incident"]["access"] == "restricted" and run["incident"]["approved"]
            assert len(run["drafts"]) == 3 and run["checklist"]
            assert client.get(path, headers=headers).json() == run
            report = {"at": datetime.now(timezone.utc).isoformat(), "provider": get_settings().llm_provider,
                      "preview": preview["provider"], "preview_model": preview.get("model", ""),
                      "preview_reason": preview.get("reason", ""), "sample": "Synthetic warehouse replay",
                      "results": results}
        reset_db_engine()
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--live", action="store_true")
    mode.add_argument("--fallback", action="store_true")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    report = replay(args.live, args.fallback)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    stages = [s for row in report["results"] for s in row["stages"] if s["source"] != "tool"]
    expected = report["provider"] if args.live else "fallback" if args.fallback else "rules"
    if args.live and expected not in {"gemini", "ollama", "cloud"}:
        raise SystemExit("Select a live provider before using --live.")
    if (len(stages) != 10 or any(s["source"] != expected for s in stages) or report["preview"] != expected
            or (args.live and (not report["preview_model"] or any(not s.get("model") for s in stages)))):
        raise SystemExit(f"FAIL. Expected every decision and the preview to use {expected}. Inspect the trace.")
    print(f"PASS. {len(stages)} decisions and the capacity preview used {expected}.")
