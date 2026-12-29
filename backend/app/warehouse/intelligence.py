"""Bounded model decisions for the logistics graph. The model sees numbers and
server-authored choices, never CSV cells, contact data, JWTs or arbitrary prose.
Only validated action codes can enter the incident record.
"""
import asyncio
import json
import logging
import time
from dataclasses import dataclass
from typing import AsyncIterator

from pydantic import BaseModel, ConfigDict, Field

from backend.app.agents.llm import create_gemini_chat_model, get_chat_model, get_gemini_key_pool
from backend.app.config import Settings, get_settings

log = logging.getLogger(__name__)


class Decision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: str = Field(pattern=r"^[a-z_]{1,40}$")
    evidence: str = Field(pattern=r"^[a-z_]{1,40}$")


@dataclass(frozen=True)
class Selection:
    action: str
    evidence: str
    source: str
    model: str = ""
    reason: str = ""
    elapsed_ms: int = 0


async def candidates(cfg: Settings) -> AsyncIterator[tuple]:
    """Use the V1 adapters and shared key cooldowns without its dispatch prompts."""
    if cfg.llm_provider == "gemini":
        keys = cfg.resolve_gemini_api_keys()
        if not keys:
            return
        pool = get_gemini_key_pool(keys)
        for name in cfg.resolve_gemini_models():
            for slot, secret in pool.acquire_candidates(name):
                yield create_gemini_chat_model(name, secret, cfg, include_reasoning_effort=False), name, pool, slot
    elif cfg.llm_provider in {"ollama", "cloud"}:
        model = cfg.ollama_model if cfg.llm_provider == "ollama" else cfg.cloud_model
        yield get_chat_model(cfg), model, None, None


async def predict(cfg: Settings, schema: dict, prompt: list[tuple[str, str]],
                  deadline: float) -> tuple[dict | None, str, str]:
    """Bound the whole provider loop, including failover, by one deadline."""
    reason = "unavailable"
    try:
        async for client, name, pool, slot in candidates(cfg):
            remaining = deadline - time.monotonic()
            if remaining <= 0.25:
                return None, "", "budget"
            try:
                runnable = client.with_structured_output(schema, method="json_schema")
                raw = await asyncio.wait_for(runnable.ainvoke(prompt), timeout=remaining)
                return raw, name, ""
            except asyncio.TimeoutError:
                return None, "", "timeout"
            except Exception as exc:
                code = getattr(exc, "status_code", None)
                reason = {401: "auth", 403: "auth", 429: "quota", 404: "model"}.get(code, "provider")
                log.warning("Warehouse model attempt failed (%s, %s, %s, %s)",
                            cfg.llm_provider, reason, type(exc).__name__, code)
                if pool and code == 429:
                    pool.mark_cooldown(slot, name, cfg.gemini_cooldown_s)
                elif pool and code in (401, 403):
                    pool.mark_disabled(slot)
                elif code is None:
                    return None, "", "invalid_response" if isinstance(exc, ValueError) else "provider"
    except Exception:
        reason = "configuration"
    return None, "", reason


async def choose(role: str, objective: str, facts: dict, choices: dict[str, str],
                 default: str, evidence: dict[str, str], deadline: float) -> Selection:
    """Choose an allowed next operation and cite one fact by its key."""
    assert default in choices and evidence and all(k in facts for k in evidence)
    started = time.monotonic()
    cfg = get_settings()

    def fallback(reason: str) -> Selection:
        return Selection(default, next(iter(evidence)), "rules" if reason == "mock" else "fallback",
                         reason=reason, elapsed_ms=round((time.monotonic()-started)*1000))

    if cfg.llm_provider == "mock":
        return fallback("mock")
    if deadline - started < 0.3:
        return fallback("budget")
    # Constrain generation as well as validation. A JSON-only request can make
    # models return an action's description instead of the machine-readable key.
    schema = {
        "title": "WarehouseDecision", "type": "object",
        "properties": {
            "action": {"type": "string", "enum": list(choices)},
            "evidence": {"type": "string", "enum": list(evidence)},
        },
        "required": ["action", "evidence"], "additionalProperties": False,
    }
    prompt = [
        ("system", "You are the " + role + " agent for a simulated logistics operator. " + objective +
         " Select only one action KEY from choices and one supporting key from evidence_keys. "
         "Respond only with a JSON object with two string fields, action and evidence. "
         "Do not issue instructions, authorise work, infer loss or return explanations."),
        ("human", json.dumps(dict(facts=facts, choices=choices, evidence_keys=list(evidence)),
                             separators=(",", ":"))),
    ]
    raw, name, reason = await predict(cfg, schema, prompt, deadline)
    if reason:
        return fallback(reason)
    try:
        result = Decision.model_validate(raw)
    except ValueError:
        return fallback("invalid_response")
    if result.action not in choices or result.evidence not in evidence:
        return fallback("invalid_choice")
    return Selection(result.action, result.evidence, cfg.llm_provider, name,
                     elapsed_ms=round((time.monotonic()-started)*1000))
