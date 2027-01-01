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


# Only keys from the current stage are eligible. Order also defines the evidence
# recorded for a rules-only or fallback decision.
SUPPORT = {
    "boundary": ("hazard",), "dependencies": ("hazard", "sites", "backup_count"),
    "deadlines": ("urgent", "gap", "capacity"), "reserves": ("capacity", "gap", "blocked_sites", "inventory"),
    "holds": ("blocked_sites",),
    "documents": ("conflicting_records",), "quality": ("held_units",), "recount": ("unresolved_units",),
    "archive": ("balanced",), "receipts": ("matched_receipts", "unresolved"),
    "count_sheet": ("unresolved",), "originals": ("conflicts",), "inspection": ("inspection_holds",),
    "scope": ("issues", "hazard"), "source": ("issues",),
    "custody": ("owners", "exposure_aed", "recorded_exposure"),
    "movements": ("excluded_aed", "unmatched_moves"), "survey": ("unverified_damage",),
    "zone": ("alarm_zone_bins", "alarm_zone_recorded_aed"),
    "deadline": ("orders_due", "proposals", "capacity", "daily_gap", "inventory"),
    "balanced": ("proposals", "daily_gap", "orders_due", "capacity", "inventory"),
    "accounts": ("priorities", "uncovered", "covered"), "capacity": ("assignment", "covered"),
    "scheduling": ("uncovered", "priorities"), "official": ("missing_official_references",),
    "transfer": ("movements_excluded", "disputed_moves"),
}


async def choose(role: str, objective: str, facts: dict, choices: dict[str, str],
                 default: str, deadline: float) -> Selection:
    """Choose an allowed next operation and cite one fact by its key."""
    support = {a: [k for k in SUPPORT[a] if k in facts] for a in choices}
    if default not in choices or not all(support.values()):
        raise ValueError("Missing supporting facts for this decision.")
    evidence = list(dict.fromkeys(k for keys in support.values() for k in keys))
    started = time.monotonic()
    cfg = get_settings()

    def fallback(reason: str) -> Selection:
        return Selection(default, support[default][0], "rules" if reason == "mock" else "fallback",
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
         " Select one action KEY from choices. Cite a fact key listed for THAT action in evidence_by_action. "
         "Respond only with a JSON object with two string fields, action and evidence. "
         "Do not issue instructions, authorise work, infer loss or return explanations."),
        ("human", json.dumps(dict(facts=facts, choices=choices, evidence_by_action=support),
                             separators=(",", ":"))),
    ]
    raw, name, reason = await predict(cfg, schema, prompt, deadline)
    if reason:
        return fallback(reason)
    try:
        result = Decision.model_validate(raw)
    except ValueError:
        return fallback("invalid_response")
    if result.action not in choices or result.evidence not in support[result.action]:
        return fallback("invalid_choice")
    return Selection(result.action, result.evidence, cfg.llm_provider, name,
                     elapsed_ms=round((time.monotonic()-started)*1000))
