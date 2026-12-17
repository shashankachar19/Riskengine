"""Pytest gate for the RiskBench 24-case automated evaluation suite."""

from __future__ import annotations

import json
from pathlib import Path

from backend.evals.run_riskbench import load_scenarios_corpus, run_riskbench

REQUIRED_CATEGORIES = {
    "spatial_physics_3d_spiral",
    "nl_constraints_fleet_obedience",
    "citizen_intel_anti_spoofing",
    "corridor_clearance_governance",
    "pii_firewall_zero_leakage",
    "rbac_tenant_dual_clock",
}
REQUIRED_SITES = {"dubai-metro-blue", "mine-crisis", "flood-response"}


def test_riskbench_corpus_covers_all_categories_and_sites() -> None:
    """Verify scenarios.json contains >= 24 cases spanning all 6 categories and 3 sites."""
    corpus = load_scenarios_corpus()
    cases = corpus["cases"]
    assert len(cases) >= 24
    assert {c["category"] for c in cases} == REQUIRED_CATEGORIES
    assert {c["site_id"] for c in cases} == REQUIRED_SITES
    assert len({c["case_id"] for c in cases}) == len(cases)


def test_riskbench_mock_suite_passes_100_percent_with_cost_model(tmp_path: Path) -> None:
    """Run full RiskBench offline suite and verify 100% pass rate & cost telemetry."""
    out_json = tmp_path / "riskbench_results.json"
    out_md = tmp_path / "riskbench_report.md"

    report = run_riskbench(
        provider="mock",
        output_json_path=out_json,
        output_md_path=out_md,
        write_outputs=True,
    )

    assert report["total_cases"] >= 24
    assert report["passed_cases"] == report["total_cases"]
    assert report["failed_cases"] == 0
    assert report["pass_rate_pct"] == 100.0
    assert set(report["category_summary"].keys()) == REQUIRED_CATEGORIES
    for cat_stats in report["category_summary"].values():
        assert cat_stats["passed"] == cat_stats["total"]

    cost_model = report["cost_per_task_model"]
    assert cost_model["measured_mode"] == "mock"
    assert cost_model["llm_max_tokens_cap"] == 384
    assert "local_sovereign_vpc" in cost_model["deployment_profiles"]
    assert "cloud_api" in cost_model["deployment_profiles"]
    assert len(report["failures_found_and_fixed"]) >= 2

    assert out_json.exists()
    assert out_md.exists()
    parsed = json.loads(out_json.read_text(encoding="utf-8"))
    assert parsed["pass_rate_pct"] == 100.0
    md_text = out_md.read_text(encoding="utf-8")
    assert "Cost-per-Task Model" in md_text
    assert "Failures Found & Fixed" in md_text
