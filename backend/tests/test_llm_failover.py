"""Offline unit tests for dual-mode Ollama / multi-key Gemini failover pool."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
import pytest

from backend.app.agents import llm as llm_mod
from backend.app.agents.llm import (
    GeminiKeyPool,
    LlmConfigurationError,
    PerceptionAssessment,
    TacticalPlanDecision,
    did_last_llm_use_fallback,
    get_chat_model,
    get_gemini_key_pool,
    get_last_llm_telemetry,
    invoke_structured_assessment,
    reset_gemini_key_pool,
)
from backend.app.config import Settings
from backend.app.main import create_app
from backend.scripts.test_llm_connection import run_llm_connection_check


class _FakeHttpError(RuntimeError):
    """Minimal exception exposing `.status_code` like OpenAI / httpx errors."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code


@pytest.fixture(autouse=True)
def _clean_gemini_pool() -> Any:
    reset_gemini_key_pool()
    yield
    reset_gemini_key_pool()


def _make_gemini_settings(
    *,
    keys: str = "AIzaSecretOne1111,AIzaSecretTwo2222,AIzaSecretThree33",
    models: str = "gemini-3.5-flash-lite,gemini-3.8-flash,gemini-4-hydrogen,gemma-4-31b-it",
    cooldown_s: float = 65.0,
) -> Settings:
    return Settings(
        _env_file=None,
        llm_provider="gemini",
        gemini_api_keys=keys,
        gemini_models=models,
        gemini_max_tokens=1024,
        gemini_timeout_s=5.0,
        gemini_cooldown_s=cooldown_s,
    )


def test_settings_key_resolution_and_base_url_normalization() -> None:
    """Verify comma-list dedupe, single-key fallback, and Gemini URL preservation."""
    cfg_pool = _make_gemini_settings(
        keys="AIzaKeyA, AIzaKeyB, AIzaKeyA, ",
    )
    assert cfg_pool.resolve_gemini_api_keys() == ["AIzaKeyA", "AIzaKeyB"]
    assert cfg_pool.resolve_gemini_models() == [
        "gemini-3.5-flash-lite",
        "gemini-3.8-flash",
        "gemini-4-hydrogen",
        "gemma-4-31b-it",
    ]
    assert cfg_pool.gemini_max_tokens == 1024
    assert cfg_pool.llm_mode_label == "GEMINI_API_POOL"

    cfg_single = Settings(
        _env_file=None,
        llm_provider="gemini",
        gemini_api_keys="",
        gemini_api_key="AIzaSingleFallbackKey",
    )
    assert cfg_single.resolve_gemini_api_keys() == ["AIzaSingleFallbackKey"]

    cfg_cloud_fallback = Settings(
        _env_file=None,
        llm_provider="gemini",
        gemini_api_keys="",
        gemini_api_key="",
        cloud_api_key="AIzaCloudFallbackKey",
    )
    assert cfg_cloud_fallback.resolve_gemini_api_keys() == ["AIzaCloudFallbackKey"]

    chat = get_chat_model(cfg_pool)
    assert str(chat.openai_api_base) == "https://generativelanguage.googleapis.com/v1beta/openai/"
    assert chat.max_tokens == 1024


def test_round_robin_distribution_across_gemini_keys(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Consecutive calls rotate evenly across available Gemini key slots."""
    cfg = _make_gemini_settings(
        keys="AIzaRoundOne1111,AIzaRoundTwo2222,AIzaRoundThree33",
        models="gemini-3.5-flash-lite",
    )
    seen_keys: list[str] = []

    class _FakeChat:
        def __init__(self, model_name: str, api_key: str) -> None:
            self._model_name = model_name
            self._api_key = api_key

        def with_structured_output(self, schema: type[Any], **kwargs: Any) -> Any:
            outer = self

            class _Run:
                async def ainvoke(self, messages: Any) -> dict[str, Any]:
                    del messages
                    seen_keys.append(outer._api_key)
                    return {
                        "parsed": PerceptionAssessment(
                            severity="critical",
                            summary="Round-robin verified.",
                            recommended_action="Proceed to RiskAnalyst.",
                        ),
                        "raw": None,
                    }

            return _Run()

    monkeypatch.setattr(
        llm_mod,
        "create_gemini_chat_model",
        lambda model_name, raw_key, settings: _FakeChat(model_name, raw_key),
    )

    async def _run_three() -> list[str | None]:
        slots: list[str | None] = []
        for _ in range(3):
            await invoke_structured_assessment(
                schema=PerceptionAssessment,
                system_prompt="Assess telemetry.",
                user_prompt="site=dubai-metro-blue",
                settings=cfg,
            )
            slots.append(get_last_llm_telemetry()["last_key_slot"])
        return slots

    slots_used = asyncio.run(_run_three())
    assert seen_keys == [
        "AIzaRoundOne1111",
        "AIzaRoundTwo2222",
        "AIzaRoundThree33",
    ]
    assert slots_used == ["key#1", "key#2", "key#3"]


def test_http_429_rotates_key_and_cools_down_slot(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """When key#1 hits HTTP 429, call rotates immediately to key#2 and cools down key#1."""
    cfg = _make_gemini_settings(
        keys="AIzaRateLimOne111,AIzaRateLimTwo222",
        models="gemini-3.5-flash-lite,gemini-3.8-flash",
    )
    attempts: list[tuple[str, str]] = []

    class _FakeChat:
        def __init__(self, model_name: str, api_key: str) -> None:
            self._model_name = model_name
            self._api_key = api_key

        def with_structured_output(self, schema: type[Any], **kwargs: Any) -> Any:
            outer = self

            class _Run:
                async def ainvoke(self, messages: Any) -> dict[str, Any]:
                    del messages
                    attempts.append((outer._model_name, outer._api_key))
                    if outer._api_key == "AIzaRateLimOne111":
                        raise _FakeHttpError(
                            429,
                            f"429 RESOURCE_EXHAUSTED for key={outer._api_key}",
                        )
                    return {
                        "parsed": PerceptionAssessment(
                            severity="extreme",
                            summary="Rotated cleanly to key#2.",
                            recommended_action="Dispatch tunnel unit.",
                        ),
                        "raw": None,
                    }

            return _Run()

    monkeypatch.setattr(
        llm_mod,
        "create_gemini_chat_model",
        lambda model_name, raw_key, settings: _FakeChat(model_name, raw_key),
    )

    res = asyncio.run(
        invoke_structured_assessment(
            schema=PerceptionAssessment,
            system_prompt="Assess breach.",
            user_prompt="site=dubai-metro-blue",
            settings=cfg,
        )
    )
    assert res.severity == "extreme"
    assert attempts == [
        ("gemini-3.5-flash-lite", "AIzaRateLimOne111"),
        ("gemini-3.5-flash-lite", "AIzaRateLimTwo222"),
    ]
    pool = get_gemini_key_pool(cfg.resolve_gemini_api_keys())
    assert pool.is_on_cooldown("key#1", "gemini-3.5-flash-lite") is True
    assert pool.is_on_cooldown("key#1", "gemini-3.8-flash") is False
    telemetry = get_last_llm_telemetry()
    assert telemetry["last_model_used"] == "gemini-3.5-flash-lite"
    assert telemetry["last_key_slot"] == "key#2"
    assert telemetry["used_fallback"] is False


def test_model_waterfall_steps_down_when_all_keys_hit_429(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """When all keys hit 429 on primary model, execution steps down to fallback model."""
    cfg = _make_gemini_settings(
        keys="AIzaWaterOne1111,AIzaWaterTwo2222",
        models="gemini-3.5-flash-lite,gemini-3.8-flash,gemma-4-31b-it",
    )
    calls: list[tuple[str, str]] = []

    class _FakeChat:
        def __init__(self, model_name: str, api_key: str) -> None:
            self._model_name = model_name
            self._api_key = api_key

        def with_structured_output(self, schema: type[Any], **kwargs: Any) -> Any:
            outer = self

            class _Run:
                async def ainvoke(self, messages: Any) -> dict[str, Any]:
                    del messages
                    calls.append((outer._model_name, outer._api_key))
                    if outer._model_name in ("gemini-3.5-flash-lite", "gemini-3.8-flash"):
                        raise _FakeHttpError(429, "RESOURCE_EXHAUSTED")
                    return {
                        "parsed": PerceptionAssessment(
                            severity="critical",
                            summary="Waterfall reached gemma-4-31b-it.",
                            recommended_action="Proceed.",
                        ),
                        "raw": None,
                    }

            return _Run()

    monkeypatch.setattr(
        llm_mod,
        "create_gemini_chat_model",
        lambda model_name, raw_key, settings: _FakeChat(model_name, raw_key),
    )

    res = asyncio.run(
        invoke_structured_assessment(
            schema=PerceptionAssessment,
            system_prompt="Assess.",
            user_prompt="site=mine-crisis",
            settings=cfg,
        )
    )
    assert res.summary == "Waterfall reached gemma-4-31b-it."
    assert [m for m, _ in calls] == [
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash-lite",
        "gemini-3.8-flash",
        "gemini-3.8-flash",
        "gemma-4-31b-it",
    ]
    assert get_last_llm_telemetry()["last_model_used"] == "gemma-4-31b-it"
    assert did_last_llm_use_fallback() is False


def test_http_400_response_format_retries_without_response_format_and_parses_json(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """When Gemma rejects response_format (HTTP 400), client retries plain invoke and extracts JSON."""
    cfg = _make_gemini_settings(
        keys="AIzaGemmaKey1111",
        models="gemma-4-31b-it",
    )
    structured_called = False
    plain_called = False

    class _FakeGemmaChat:
        def with_structured_output(self, schema: type[Any], **kwargs: Any) -> Any:
            class _Run:
                async def ainvoke(self, messages: Any) -> Any:
                    nonlocal structured_called
                    del messages
                    structured_called = True
                    raise _FakeHttpError(
                        400,
                        "JSON mode / response_format json_object is not enabled for this model",
                    )

            return _Run()

        async def ainvoke(self, messages: Any) -> AIMessage:
            nonlocal plain_called
            del messages
            plain_called = True
            return AIMessage(
                content=(
                    "Here is the tactical JSON:\n```json\n"
                    '{"severity": "critical", "summary": "Gemma plain JSON retry succeeded.", '
                    '"recommended_action": "Escalate to RouteNavigator."}\n```'
                )
            )

    monkeypatch.setattr(
        llm_mod,
        "create_gemini_chat_model",
        lambda model_name, raw_key, settings: _FakeGemmaChat(),
    )

    res = asyncio.run(
        invoke_structured_assessment(
            schema=PerceptionAssessment,
            system_prompt="Assess.",
            user_prompt="site=flood-response",
            settings=cfg,
        )
    )
    assert structured_called is True
    assert plain_called is True
    assert res.severity == "critical"
    assert res.summary == "Gemma plain JSON retry succeeded."
    assert get_last_llm_telemetry()["last_model_used"] == "gemma-4-31b-it"
    assert did_last_llm_use_fallback() is False


def test_http_401_disables_invalid_key_and_all_failures_fallback_safely(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Invalid key (401) is disabled; total exhaustion triggers safe deterministic fallback with zero leaked keys."""
    secret_a = "AIzaVerySecretRevokedAlpha999"
    secret_b = "AIzaVerySecretQuotaBeta888"
    cfg = _make_gemini_settings(
        keys=f"{secret_a},{secret_b}",
        models="gemini-3.5-flash-lite,gemini-3.8-flash",
    )

    class _AlwaysFailChat:
        def __init__(self, api_key: str) -> None:
            self._api_key = api_key

        def with_structured_output(self, schema: type[Any], **kwargs: Any) -> Any:
            outer = self

            class _Run:
                async def ainvoke(self, messages: Any) -> Any:
                    del messages
                    if outer._api_key == secret_a:
                        raise _FakeHttpError(
                            401,
                            f"401 API_KEY_INVALID for Bearer {outer._api_key}",
                        )
                    raise _FakeHttpError(
                        429,
                        f"429 RESOURCE_EXHAUSTED ?key={outer._api_key}",
                    )

            return _Run()

    monkeypatch.setattr(
        llm_mod,
        "create_gemini_chat_model",
        lambda model_name, raw_key, settings: _AlwaysFailChat(raw_key),
    )

    with caplog.at_level(logging.INFO):
        decision = asyncio.run(
            invoke_structured_assessment(
                schema=TacticalPlanDecision,
                system_prompt="Select responder.",
                user_prompt=(
                    "site=dubai-metro-blue\n"
                    "commander_note=Ambulances are unavailable on Sheikh Zayed Road, so deploy some other available resources\n"
                    "excluded_unit_ids=[]\n"
                    "replan_count=1\n"
                ),
                settings=cfg,
            )
        )

    assert isinstance(decision, TacticalPlanDecision)
    assert decision.added_resources == []
    assert did_last_llm_use_fallback() is True
    telemetry = get_last_llm_telemetry()
    assert telemetry["last_key_slot"] == "none"
    assert telemetry["used_fallback"] is True

    pool = get_gemini_key_pool(cfg.resolve_gemini_api_keys())
    assert pool.is_disabled("key#1") is True

    # Zero raw API keys may ever appear in logs or telemetry
    combined_logs = "\n".join(rec.getMessage() for rec in caplog.records)
    assert secret_a not in combined_logs
    assert secret_b not in combined_logs
    assert secret_a not in str(telemetry)
    assert secret_b not in str(telemetry)


def test_health_endpoint_diagnostics_never_leak_secrets(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """GET /api/health exposes integer key count and mode label with zero raw keys."""
    secret_1 = "AIzaHealthSecretOne123456"
    secret_2 = "AIzaHealthSecretTwo654321"
    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEYS", f"{secret_1},{secret_2}")

    app = create_app()
    client = TestClient(app)
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body_text = resp.text
    assert secret_1 not in body_text
    assert secret_2 not in body_text

    payload = resp.json()
    assert payload["status"] == "ok"
    assert payload["llm_provider"] == "gemini"
    assert payload["llm_configured_keys"] == 2
    assert payload["llm_mode_label"] == "GEMINI_API_POOL"
    assert payload["llm_models"] == [
        "gemini-3.5-flash-lite",
        "gemini-3.8-flash",
        "gemini-4-hydrogen",
        "gemma-4-31b-it",
    ]


def test_ollama_preserves_384_max_tokens_and_cli_smoke_script_blocks_fake_units() -> None:
    """Ollama keeps llm_max_tokens=384 and test_llm_connection blocks fake units offline."""
    ollama_cfg = Settings(
        _env_file=None,
        llm_provider="ollama",
        ollama_model="hermes3:8b",
    )
    assert ollama_cfg.llm_max_tokens == 384
    assert ollama_cfg.llm_mode_label == "LOCAL_OLLAMA"
    ollama_chat = get_chat_model(ollama_cfg)
    assert ollama_chat.max_tokens == 384

    bad_gemini = Settings(
        _env_file=None,
        llm_provider="gemini",
        gemini_api_keys="",
        gemini_api_key="",
        cloud_api_key="",
    )
    with pytest.raises(LlmConfigurationError):
        get_chat_model(bad_gemini)

    mock_cfg = Settings(_env_file=None, llm_provider="mock")
    result = asyncio.run(run_llm_connection_check(mock_cfg))
    assert result["provider"] == "mock"
    assert result["mode_label"] == "MOCK"
    assert result["fake_units_blocked"] is True
    assert result["decision"]["added_resources"] == []


def test_reasoning_effort_low_on_gemini_omitted_on_gemma_and_stripped_on_400(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify reasoning_effort='low' is sent on gemini-*, omitted on gemma-*, and stripped on HTTP 400."""
    cfg = _make_gemini_settings(
        keys="AIzaReasKey1111",
        models="gemini-3.8-flash",
    )
    assert Settings(_env_file=None, llm_provider="gemini").gemini_timeout_s == 15.0

    gemini_client = llm_mod.create_gemini_chat_model("gemini-3.8-flash", "AIzaReasKey1111", cfg)
    assert gemini_client._default_params.get("reasoning_effort") == "low"

    gemma_client = llm_mod.create_gemini_chat_model("gemma-4-31b-it", "AIzaReasKey1111", cfg)
    assert "reasoning_effort" not in gemma_client._default_params

    seen_flags: list[bool] = []

    class _FakeReasoningChat:
        def __init__(self, model_name: str, use_reasoning: bool) -> None:
            self._model_name = model_name
            self._use_reasoning = use_reasoning

        def with_structured_output(self, schema: type[Any], **kwargs: Any) -> Any:
            outer = self

            class _Run:
                async def ainvoke(self, messages: Any) -> dict[str, Any]:
                    del messages
                    seen_flags.append(outer._use_reasoning)
                    if outer._use_reasoning:
                        raise _FakeHttpError(
                            400,
                            "Invalid argument: parameter reasoning_effort is not supported on this endpoint",
                        )
                    return {
                        "parsed": PerceptionAssessment(
                            severity="critical",
                            summary="Retried cleanly without reasoning_effort.",
                            recommended_action="Proceed.",
                        ),
                        "raw": None,
                    }

            return _Run()

    def _fake_factory(
        model_name: str,
        raw_key: str,
        settings: Settings,
        *,
        include_reasoning_effort: bool | None = None,
    ) -> _FakeReasoningChat:
        del raw_key, settings
        use_r = (
            llm_mod.should_send_gemini_reasoning_effort(model_name)
            if include_reasoning_effort is None
            else bool(include_reasoning_effort)
        )
        return _FakeReasoningChat(model_name, use_r)

    monkeypatch.setattr(llm_mod, "create_gemini_chat_model", _fake_factory)

    res = asyncio.run(
        invoke_structured_assessment(
            schema=PerceptionAssessment,
            system_prompt="Assess.",
            user_prompt="site=dubai-metro-blue",
            settings=cfg,
        )
    )
    assert seen_flags == [True, False]
    assert res.summary == "Retried cleanly without reasoning_effort."
    assert did_last_llm_use_fallback() is False


def test_tactical_plan_decision_coerces_string_added_resources_and_drops_roster_or_generic() -> None:
    """String items in added_resources coerce valid external rigs and drop roster/generic entries."""
    plan = TacticalPlanDecision.model_validate(
        {
            "selected_unit_id": "DCD-4",
            "newly_excluded_unit_ids": ["DCD-2"],
            "added_resources": [
                "RTA-BUS-1",
                "Ambulance 2",
                "some other available resources",
                "Mobile Pump",
                {"name": "DCD-4", "type": "Internal"},
            ],
            "avoided_corridors": ["Sheikh Zayed Road"],
            "tactical_summary": "Dispatched DCD-4 and Mobile Pump.",
            "safety_rationale": "Medical units unavailable; avoiding SZR.",
        }
    )
    assert len(plan.added_resources) == 1
    assert plan.added_resources[0].name == "Mobile Pump"
    assert plan.added_resources[0].note == "External Support Unit"

    generic_only = TacticalPlanDecision.model_validate(
        {
            "selected_unit_id": "DCD-4",
            "added_resources": ["RTA-BUS-1", "other available units"],
            "tactical_summary": "Switched to DCD-4.",
            "safety_rationale": "Zero fake units spawned.",
        }
    )
    assert generic_only.added_resources == []


def test_schema_mismatch_skips_remaining_keys_on_same_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Pure ValidationError on key#1 advances straight to next model instead of burning remaining keys."""
    cfg = _make_gemini_settings(
        keys="AIzaSchOne111,AIzaSchTwo222,AIzaSchThree333",
        models="gemini-3.5-flash-lite,gemini-3.8-flash",
    )
    calls: list[tuple[str, str]] = []

    class _FakeSchemaChat:
        def __init__(self, model_name: str, api_key: str) -> None:
            self._model_name = model_name
            self._api_key = api_key

        def with_structured_output(self, schema: type[Any], **kwargs: Any) -> Any:
            outer = self

            class _Run:
                async def ainvoke(self, messages: Any) -> dict[str, Any]:
                    del messages
                    calls.append((outer._model_name, outer._api_key))
                    if outer._model_name == "gemini-3.5-flash-lite":
                        return {
                            "parsed": None,
                            "raw": AIMessage(content='{"bad_field_only": true}'),
                        }
                    return {
                        "parsed": PerceptionAssessment(
                            severity="critical",
                            summary="Stepped straight to gemini-3.8-flash.",
                            recommended_action="Proceed.",
                        ),
                        "raw": None,
                    }

            return _Run()

    monkeypatch.setattr(
        llm_mod,
        "create_gemini_chat_model",
        lambda model_name, raw_key, settings: _FakeSchemaChat(model_name, raw_key),
    )

    res = asyncio.run(
        invoke_structured_assessment(
            schema=PerceptionAssessment,
            system_prompt="Assess.",
            user_prompt="site=dubai-metro-blue",
            settings=cfg,
        )
    )
    assert res.summary == "Stepped straight to gemini-3.8-flash."
    assert calls == [
        ("gemini-3.5-flash-lite", "AIzaSchOne111"),
        ("gemini-3.8-flash", "AIzaSchTwo222"),
    ]

