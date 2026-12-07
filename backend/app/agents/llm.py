"""Unified dual/test-mode LLM adapter (Ollama, Cloud OpenAI-compatible, and Mock)."""

from __future__ import annotations

import json
import re
from typing import Any, Generic, TypeVar

from langchain_core.messages import HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI
from pydantic import BaseModel, ConfigDict, Field

from backend.app.config import Settings, get_settings
from backend.app.schemas.protocol import TelemetrySeverity

SchemaT = TypeVar("SchemaT", bound=BaseModel)


class LlmConfigurationError(ValueError):
    """Raised when active LLM provider settings are incomplete or invalid."""


class PerceptionAssessment(BaseModel):
    """Structured telemetry triage summary produced by Perception agent."""

    model_config = ConfigDict(extra="forbid")

    severity: TelemetrySeverity
    summary: str = Field(..., min_length=1)
    recommended_action: str = Field(..., min_length=1)


class RiskAssessment(BaseModel):
    """Structured personnel exposure & risk summary by RiskAnalyst agent."""

    model_config = ConfigDict(extra="forbid")

    exposure_rating: str = Field(..., min_length=1)
    summary: str = Field(..., min_length=1)
    safety_notes: str = Field(..., min_length=1)


class RoutePlanRationale(BaseModel):
    """Structured corridor justification produced by RouteNavigator agent."""

    model_config = ConfigDict(extra="forbid")

    summary: str = Field(..., min_length=1)
    safety_notes: str = Field(..., min_length=1)


class AuditSummary(BaseModel):
    """Structured dispatch & compliance summary produced by AuditSafety."""

    model_config = ConfigDict(extra="forbid")

    compliance_notes: str = Field(..., min_length=1)
    summary: str = Field(..., min_length=1)


def ensure_openai_v1_base_url(base_url: str) -> str:
    """Normalize an OpenAI-compatible base URL so it terminates cleanly with /v1."""
    stripped = base_url.strip().rstrip("/")
    if not stripped:
        raise LlmConfigurationError("LLM base_url must not be empty.")
    if stripped.endswith("/v1"):
        return stripped
    return f"{stripped}/v1"


def _extract_json_object_text(raw_text: str) -> str:
    """Extract the first JSON object payload from raw or markdown-fenced text."""
    trimmed = raw_text.strip()
    fence_match = re.search(
        r"```(?:json)?\s*(\{.*?\})\s*```",
        trimmed,
        flags=re.DOTALL | re.IGNORECASE,
    )
    if fence_match:
        return fence_match.group(1).strip()

    first_brace = trimmed.find("{")
    last_brace = trimmed.rfind("}")
    if first_brace != -1 and last_brace > first_brace:
        return trimmed[first_brace : last_brace + 1]

    return trimmed


def parse_structured_model_output(
    raw_content: Any,
    schema: type[SchemaT],
) -> SchemaT:
    """Parse raw model text or dict output into a validated Pydantic v2 model."""
    if isinstance(raw_content, schema):
        return raw_content
    if isinstance(raw_content, dict):
        return schema.model_validate(raw_content)

    text = (
        str(getattr(raw_content, "content", raw_content))
        if not isinstance(raw_content, str)
        else raw_content
    )
    json_candidate = _extract_json_object_text(text)
    loaded = json.loads(json_candidate)
    return schema.model_validate(loaded)


def _extract_kv(prompt_text: str, key: str, default: str) -> str:
    """Read a lightweight `key=value` token from deterministic prompt inputs."""
    match = re.search(rf"{re.escape(key)}=([^\s,;]+)", prompt_text)
    return match.group(1) if match else default


def _build_mock_structured_instance(
    schema: type[SchemaT],
    prompt_text: str,
) -> SchemaT:
    """Produce deterministic offline structured output matching the schema."""
    site_id = _extract_kv(prompt_text, "site", "unknown-site")
    severity_raw = _extract_kv(prompt_text, "severity", "critical")
    severity: TelemetrySeverity = (
        severity_raw  # type: ignore[assignment]
        if severity_raw in ("elevated", "critical", "extreme")
        else "critical"
    )
    sensor_id = _extract_kv(prompt_text, "sensor", "PRIMARY-SENSOR")
    exposed = _extract_kv(prompt_text, "exposed_crew", "0")
    mode = _extract_kv(prompt_text, "mode", "ground")
    blocked_edges = _extract_kv(prompt_text, "blocked_edges", "0")
    authority = _extract_kv(prompt_text, "authority", "SITE-CONTROL")

    if schema is PerceptionAssessment:
        return schema.model_validate(
            {
                "severity": severity,
                "summary": (
                    f"[{site_id}] Sensor {sensor_id} reported {severity} "
                    "threshold exceedance."
                ),
                "recommended_action": (
                    "Evaluate exposed sector personnel and compute safe bypass."
                ),
            }
        )

    if schema is RiskAssessment:
        return schema.model_validate(
            {
                "exposure_rating": severity.upper(),
                "summary": (
                    f"[{site_id}] Confirmed {exposed} anonymized personnel in "
                    "hazard perimeter."
                ),
                "safety_notes": (
                    "PII-free headcount verified; authorize autonomous route "
                    "navigation."
                ),
            }
        )

    if schema is RoutePlanRationale:
        mode_note = (
            "Primary ground corridor severed; switching to direct 180 km/h "
            "aerial extraction vector."
            if mode == "aerial"
            else (
                f"Dynamic weighted A* bypass avoids {blocked_edges} "
                "compromised road edge(s)."
            )
        )
        return schema.model_validate(
            {
                "summary": f"[{site_id}] {mode_note}",
                "safety_notes": (
                    f"Verified {mode} extraction corridor clear of active "
                    "blockage perimeter."
                ),
            }
        )

    if schema is AuditSummary:
        return schema.model_validate(
            {
                "compliance_notes": (
                    f"[{authority}] HITL-409 human sign-off recorded; zero "
                    "unredacted PII exposed."
                ),
                "summary": (
                    f"[{site_id}] Dispatch confirmed and incident telemetry "
                    "archived for regulatory audit."
                ),
            }
        )

    raise LlmConfigurationError(
        f"MockCrisisChatModel has no deterministic fixture for {schema.__name__}."
    )


class _MockStructuredRunnable(Generic[SchemaT]):
    """Minimal LangChain-compatible runnable wrapping deterministic fixtures."""

    def __init__(self, schema: type[SchemaT]) -> None:
        self._schema = schema

    def _flatten_prompt(self, payload: Any) -> str:
        if isinstance(payload, str):
            return payload
        if isinstance(payload, list):
            parts = [
                str(getattr(item, "content", item)) for item in payload
            ]
            return "\n".join(parts)
        return str(payload)

    def invoke(self, payload: Any, **kwargs: Any) -> SchemaT:
        """Return deterministic Pydantic structured response synchronously."""
        del kwargs
        return _build_mock_structured_instance(
            self._schema, self._flatten_prompt(payload)
        )

    async def ainvoke(self, payload: Any, **kwargs: Any) -> SchemaT:
        """Return deterministic Pydantic structured response asynchronously."""
        return self.invoke(payload, **kwargs)


class MockCrisisChatModel:
    """Offline test adapter implementing `.with_structured_output(schema)`."""

    model_name: str = "mock-crisis-llm"

    def with_structured_output(
        self,
        schema: type[SchemaT],
        **kwargs: Any,
    ) -> _MockStructuredRunnable[SchemaT]:
        """Return a deterministic runnable emitting valid schema instances."""
        del kwargs
        return _MockStructuredRunnable(schema)


def get_chat_model(
    app_settings: Settings | None = None,
) -> ChatOpenAI | MockCrisisChatModel:
    """Construct the active LLM adapter configured by `LLM_PROVIDER`."""
    settings = app_settings or get_settings()

    if settings.llm_provider == "mock":
        return MockCrisisChatModel()

    if settings.llm_provider == "ollama":
        return ChatOpenAI(
            model=settings.ollama_model,
            base_url=ensure_openai_v1_base_url(settings.ollama_base_url),
            api_key="ollama",
            temperature=0.0,
            timeout=60.0,
        )

    if settings.llm_provider == "cloud":
        api_key = settings.cloud_api_key.strip()
        model_name = settings.cloud_model.strip()
        if not api_key or not model_name:
            raise LlmConfigurationError(
                "CLOUD_API_KEY and CLOUD_MODEL are required when "
                "LLM_PROVIDER=cloud."
            )
        base_url = settings.cloud_api_base_url.strip() or None
        return ChatOpenAI(
            model=model_name,
            base_url=base_url,
            api_key=api_key,
            temperature=0.0,
            timeout=60.0,
        )

    raise LlmConfigurationError(
        f"Unsupported LLM provider '{settings.llm_provider}'."
    )


async def invoke_structured_assessment(
    schema: type[SchemaT],
    system_prompt: str,
    user_prompt: str,
    settings: Settings | None = None,
) -> SchemaT:
    """Invoke the configured LLM cleanly with JSON/Ollama compatibility fallback."""
    cfg = settings or get_settings()
    model = get_chat_model(cfg)
    messages = [
        SystemMessage(
            content=(
                f"{system_prompt}\n"
                f"Respond ONLY with valid JSON matching schema fields: "
                f"{list(schema.model_fields.keys())}."
            )
        ),
        HumanMessage(content=user_prompt),
    ]

    if isinstance(model, MockCrisisChatModel):
        return await model.with_structured_output(schema).ainvoke(messages)

    structured_method = (
        "json_mode" if cfg.llm_provider == "ollama" else "json_schema"
    )
    runnable = model.with_structured_output(
        schema,
        method=structured_method,
        include_raw=True,
    )
    try:
        response: Any = await runnable.ainvoke(messages)
        parsed = response.get("parsed") if isinstance(response, dict) else None
        if isinstance(parsed, schema):
            return parsed
        raw_msg = response.get("raw") if isinstance(response, dict) else response
        return parse_structured_model_output(raw_msg, schema)
    except Exception:
        # Final fallback: plain text completion parsed for fenced/raw JSON block.
        raw_fallback = await model.ainvoke(messages)
        return parse_structured_model_output(raw_fallback, schema)
