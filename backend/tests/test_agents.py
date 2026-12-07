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
    assert len(ALL_AGENT_TOOLS) == 3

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
