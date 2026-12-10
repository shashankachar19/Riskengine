"""Unified dual/test-mode LLM adapter (Ollama, Cloud OpenAI-compatible, and Mock)."""

from __future__ import annotations

import asyncio
from contextvars import ContextVar
import json
import logging
import re
from typing import Any, Generic, TypeVar

from langchain_core.messages import HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI
from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.app.config import Settings, get_settings
from backend.app.schemas.protocol import (
    AddedResourceSpec,
    FleetCategory,
    TelemetrySeverity,
)

logger = logging.getLogger(__name__)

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


class CommanderConstraints(BaseModel):
    """Structured tactical constraints parsed from HITL commander directives."""

    model_config = ConfigDict(extra="forbid")

    allow_aerial: bool = True
    force_aerial: bool = False
    avoid_keywords: list[str] = Field(default_factory=list)
    contingency_preference: str = "default"
    widen_perimeter: bool = False
    excluded_units: list[str] = Field(default_factory=list)
    switch_resource: bool = False


class TacticalPlanDecision(BaseModel):
    """Unified structured fleet selection and routing plan from LLM planner."""

    model_config = ConfigDict(extra="forbid")

    selected_unit_id: str = Field(..., min_length=1)
    newly_excluded_unit_ids: list[str] = Field(default_factory=list)
    added_resources: list[AddedResourceSpec] = Field(default_factory=list)
    avoided_corridors: list[str] = Field(default_factory=list)
    allow_aerial: bool = True
    force_aerial: bool = False
    allow_staging_contingency: bool = False
    avoid_keywords: list[str] = Field(default_factory=list)
    force_alternate_corridor: bool = False
    applied_constraint_badges: list[str] = Field(default_factory=list)
    tactical_summary: str = Field(..., min_length=1)
    safety_rationale: str = Field(..., min_length=1)

    @field_validator("added_resources", mode="after")
    @classmethod
    def _reject_generic_added_resources(
        cls, value: list[AddedResourceSpec]
    ) -> list[AddedResourceSpec]:
        """Filter vague placeholder phrases so fake units never enter the fleet."""
        return [item for item in value if not is_generic_resource_phrase(item.name)]


_LAST_LLM_FALLBACK_USED: ContextVar[bool] = ContextVar(
    "last_llm_fallback_used", default=False
)


def did_last_llm_use_fallback() -> bool:
    """Return True if the latest `invoke_structured_assessment` fell back due to transport error."""
    return bool(_LAST_LLM_FALLBACK_USED.get())


_AERIAL_TERM_PATTERN = re.compile(
    r"\b(?:helicopter|helicopters|heli|helis|air[\-\s]*1|aircraft|aircrafts|"
    r"air\s*crafts?|chopper|choppers|aerial|aviation|airlift|air\s*support|"
    r"flying|fly|air[-\s]*rescue|hoist)\b",
    flags=re.IGNORECASE,
)

_NEGATION_SIGNAL_PATTERN = re.compile(
    r"\b(?:not\s+available|no|not|isnt|isn'?t|arent|aren'?t|dont|don'?t|"
    r"cant|can'?t|wont|won'?t|wouldnt|wouldn'?t|couldnt|couldn'?t|"
    r"lack(?:ing|s)?|missing|unavailable|grounded|offline|down|broken|"
    r"without|avoid(?:ing)?|cancel(?:led|ed)?|instead|work\s*around|"
    r"workaround|zero|unable|disabled)\b",
    flags=re.IGNORECASE,
)

_NON_AERIAL_CONTINGENCY_PATTERN = re.compile(
    r"\b(?:ground\s+only|road\s+only|use\s+boat|by\s+boat|raft|"
    r"rope[-\s]+bridge|staging|surface\s+only|non[-\s]+aerial|"
    r"alternative\s+ground)\b",
    flags=re.IGNORECASE,
)

_POSITIVE_AERIAL_PATTERN = re.compile(
    r"\b(?:aerial|helicopter|helicopters|chopper|choppers|air[-\s]*rescue|"
    r"hoist|airlift|air[\-\s]*1|aircraft|aircrafts|heli|aviation|fly)\b",
    flags=re.IGNORECASE,
)

_AVOID_CLAUSE_PATTERN = re.compile(
    r"\b(?:avoid|exclude|block|skip|bypass|closed)\s+(?:the\s+|using\s+)?"
    r"([a-z0-9][a-z0-9\s\-]{2,42})",
    flags=re.IGNORECASE,
)

_UNIT_MENTION_PATTERN = re.compile(
    r"\b(?:"
    r"(?:(?:dcd|rta|sdrf|ndrf|pwd)\s+)?"
    r"(?:tunnel\s+rescue\s+unit|rapid\s+response\s+(?:unit|team)|"
    r"rescue\s+(?:unit|squad|convoy)|recovery\s+unit|extraction\s+(?:bus|team|squad)|"
    r"trauma\s+van|ground\s+rescue\s+convoy|ambulance|unit|team|squad|convoy|van|bus|truck)"
    r"\s+(?:alpha|bravo|[0-9]+)"
    r"|(?:amb|dcd|rta|sdrf|ndrf|hur|mrs|air|tru|etv)[-\s]*(?:alpha|[0-9]+)"
    r")\b",
    flags=re.IGNORECASE,
)

_ADD_RESOURCE_CLAUSE_PATTERN = re.compile(
    r"\b(?:deploy|add|send|dispatch|call\s+in|request|allocate|bring\s+in|mobilize|Deploy|Add)\s+"
    r"(?:(?:a|an|two|three|four|one|[0-9]+)\s+)?"
    r"(?:(?:extra|additional|more|new|backup)\s+)?"
    r"([a-zA-Z0-9][a-zA-Z0-9\s\-]{2,48})",
    flags=re.IGNORECASE,
)

_NUMBER_WORDS = {
    "a": 1,
    "an": 1,
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
}


def _infer_added_category(text: str) -> tuple[FleetCategory, str, int]:
    """Infer fleet category, mode capability, and crew capacity from natural language."""
    lower = text.lower()
    if any(k in lower for k in ("helicopter", "chopper", "air ", "medevac air", "uav", "drone")):
        return "aerial", "aerial", 8
    if any(k in lower for k in ("ambulance", "medical", "trauma", "paramedic")):
        return "medical", "ground", 4
    if any(k in lower for k in ("crane", "excavator", "heavy", "pump", "utility", "fire engine", "engine")):
        return "heavy", "staging", 6
    if "bus" in lower:
        return "rescue", "ground", 18
    return "rescue", "ground", 6


_GENERIC_FILLER_TOKENS = {
    "some",
    "any",
    "other",
    "another",
    "different",
    "alternate",
    "alternative",
    "available",
    "remaining",
    "existing",
    "ready",
    "spare",
    "nearby",
    "free",
    "additional",
    "extra",
    "more",
    "new",
    "backup",
    "all",
    "the",
    "a",
    "an",
    "mutual",
    "aid",
    "which",
    "is",
    "are",
    "please",
    "workaround",
    "none",
    "unknown",
    "default",
}

_GENERIC_PLACEHOLDER_NOUNS = {
    "resource",
    "resources",
    "unit",
    "units",
    "team",
    "teams",
    "vehicle",
    "vehicles",
    "responder",
    "responders",
    "asset",
    "assets",
    "option",
    "options",
    "workaround",
    "workarounds",
    "alternative",
    "alternatives",
    "backup",
    "backups",
    "way",
    "ways",
    "solution",
    "solutions",
    "help",
    "support",
    "crew",
    "crews",
    "staff",
    "equipment",
}

_VAGUE_MODIFIER_TOKENS = {
    "some",
    "any",
    "other",
    "another",
    "different",
    "alternative",
    "alternate",
    "available",
    "remaining",
    "existing",
}


def is_generic_resource_phrase(phrase: str) -> bool:
    """Return True if phrase is a non-specific placeholder (e.g. 'some other available resources')."""
    cleaned = " ".join(re.sub(r"[^a-zA-Z0-9\-\s]", " ", phrase).split()).strip().lower()
    if not cleaned or len(cleaned) < 3:
        return True
    tokens = [tok for tok in re.split(r"[\s\-]+", cleaned) if tok]
    if not tokens:
        return True
    meaningful = [tok for tok in tokens if tok not in _GENERIC_FILLER_TOKENS]
    if not meaningful:
        return True
    # Phrases like "other available resources" or "some backup units" only carry generic nouns
    if all(tok in (_GENERIC_FILLER_TOKENS | _GENERIC_PLACEHOLDER_NOUNS) for tok in tokens):
        return True
    if any(tok in _VAGUE_MODIFIER_TOKENS for tok in tokens) and all(
        tok in (_GENERIC_FILLER_TOKENS | _GENERIC_PLACEHOLDER_NOUNS) for tok in meaningful
    ):
        return True
    return False


def extract_unavailable_categories(commander_note: str) -> list[str]:
    """Identify site fleet categories marked unavailable (e.g. plural 'ambulances are not available')."""
    clean_note = commander_note.strip()
    if not clean_note or is_generic_replan_note(clean_note):
        return []
    categories: list[str] = []
    # Match plural or blanket class unavailability ("ambulances are not available", "no ambulances", "all ambulances"),
    # never single numbered unit mentions like "Ambulance 2 is stuck".
    has_plural_medical = bool(
        re.search(
            r"\b(?:ambulances|all\s+ambulances?|no\s+ambulances?|medical\s+(?:units|vans|vehicles)|medevac\s+vans)\b",
            clean_note,
            flags=re.IGNORECASE,
        )
    )
    if has_plural_medical and (
        _NEGATION_SIGNAL_PATTERN.search(clean_note)
        or _UNIT_UNAVAILABLE_SIGNAL_PATTERN.search(clean_note)
    ):
        categories.append("medical")
    return categories


def sanitize_added_resources(specs: list[AddedResourceSpec]) -> list[AddedResourceSpec]:
    """Drop non-specific placeholder resource specs cleanly."""
    return [spec for spec in specs if not is_generic_resource_phrase(spec.name)]


def extract_added_resources(commander_note: str) -> list[AddedResourceSpec]:
    """Deterministically parse plain-language concrete resource additions (never vague phrases)."""
    clean_note = commander_note.strip()
    if not clean_note or is_generic_replan_note(clean_note):
        return []

    full_pattern = re.compile(
        r"\b(?:deploy|add|send|call\s+in|request|allocate|bring\s+in|mobilize)\s+"
        r"(?:(?P<qty>a|an|one|two|three|four|[0-9]+)\s+)?"
        r"(?:(?:extra|additional|more|new|backup)\s+)*"
        r"(?P<phrase>[a-zA-Z0-9][a-zA-Z0-9\s\-]{2,48})",
        flags=re.IGNORECASE,
    )
    results: list[AddedResourceSpec] = []
    seen_names: set[str] = set()
    for match in full_pattern.finditer(clean_note):
        qty_raw = (match.group("qty") or "1").lower().strip()
        qty = (
            _NUMBER_WORDS[qty_raw]
            if qty_raw in _NUMBER_WORDS
            else (int(qty_raw) if qty_raw.isdigit() else 1)
        )
        qty = max(1, min(4, qty))

        phrase = re.split(
            r"\b(?:and\s+(?:mark|avoid|exclude|skip|block)|and\b|avoid\b|mark\b|stuck\b|because\b)\b|[,.;!?]",
            match.group("phrase"),
            maxsplit=1,
            flags=re.IGNORECASE,
        )[0].strip()
        if not phrase or len(phrase) < 3:
            continue
        if is_generic_resource_phrase(phrase) or _UNIT_SWAP_PHRASE_PATTERN.fullmatch(phrase):
            continue

        category, mode_cap, default_cap = _infer_added_category(phrase)
        formatted_base = _format_unit_mention(phrase)
        if qty > 1 and formatted_base.lower().endswith("s") and not formatted_base.lower().endswith("bus"):
            singular_base = formatted_base[:-1]
        else:
            singular_base = formatted_base

        for idx in range(1, qty + 1):
            label = f"{singular_base} {idx}" if qty > 1 else singular_base
            if is_generic_resource_phrase(label):
                continue
            norm = label.lower()
            if norm in seen_names:
                continue
            seen_names.add(norm)
            results.append(
                AddedResourceSpec(
                    name=label,
                    category=category,
                    mode_capability=mode_cap,  # type: ignore[arg-type]
                    capacity=default_cap,
                    note="Commander requested mutual-aid deployment",
                )
            )
    return results

_UNIT_UNAVAILABLE_SIGNAL_PATTERN = re.compile(
    r"\b(?:stuck|traffic|blocked|delayed|unavailable|not\s+available|busy|"
    r"broken|broke|down|offline|disabled|damaged|unable|exclude|skip|"
    r"reassign|replace|swap|switch)\b",
    flags=re.IGNORECASE,
)

_UNIT_SWAP_PHRASE_PATTERN = re.compile(
    r"\b(?:"
    r"(?:some\s+|any\s+)?(?:other|another|different|alternate|alternative|remaining|spare|backup)"
    r"(?:\s+(?:available|remaining|ready|nearby|free|existing))*"
    r"\s+(?:resources?|units?|teams?|vehicles?|responders?|ambulances?|crews?|squads?|assets?|vans?|buses?)"
    r"|(?:swap|switch|change|replace|reallocate|reassign)\s+"
    r"(?:the\s+)?(?:responder|unit|team|vehicle|ambulance|resource|squad)"
    r")\b",
    flags=re.IGNORECASE,
)

_GENERIC_UNIT_LABEL_PATTERN = re.compile(
    r"^(?:unit|team|squad|vehicle|responder)\s+(?:alpha|bravo|[0-9]+)$",
    flags=re.IGNORECASE,
)


def _format_unit_mention(raw_text: str) -> str:
    """Format an extracted unit mention cleanly for display and deduplication."""
    cleaned = " ".join(raw_text.split()).strip()
    if "-" in cleaned and " " not in cleaned:
        return cleaned.upper()
    words: list[str] = []
    for word in cleaned.split(" "):
        upper_word = word.upper()
        if upper_word in {"DCD", "RTA", "SDRF", "NDRF", "AMB", "MRS", "HUR", "AIR"}:
            words.append(upper_word)
        else:
            words.append(word.capitalize())
    return " ".join(words)


def _unit_matches_existing(candidate: str, existing: list[str]) -> bool:
    """Return True if candidate is already represented in existing unit list."""
    cand_norm = re.sub(r"[^a-z0-9]+", " ", candidate.lower()).strip()
    if not cand_norm:
        return True
    for item in existing:
        item_norm = re.sub(r"[^a-z0-9]+", " ", item.lower()).strip()
        if item_norm == cand_norm or item_norm in cand_norm or cand_norm in item_norm:
            return True
    return False


_GENERIC_REPLAN_NOTES = {
    "commander requested alternate corridor replanning",
    "commander rejected route — compute an alternate safe bypass corridor",
    "commander rejected route - compute an alternate safe bypass corridor",
    "commander rejected route",
    "commander authorized emergency override",
    "commander authorized hitl-409 override",
    "commander directive logged",
}


def is_generic_replan_note(commander_note: str) -> bool:
    """Return True if note is empty or standard UI/inject boilerplate with no tactical rule."""
    normalized = " ".join(commander_note.strip().lower().split()).rstrip(".!?")
    if not normalized:
        return True
    if normalized in _GENERIC_REPLAN_NOTES:
        return True
    if normalized.startswith("live hazard injected at ["):
        return True
    return False


def extract_deterministic_constraints(
    commander_note: str,
    current_unit_label: str | None = None,
) -> CommanderConstraints:
    """Deterministically parse aerial, road, and responder-unit exclusions from note."""
    clean_note = commander_note.strip()
    if not clean_note or is_generic_replan_note(clean_note):
        return CommanderConstraints()

    note_lower = clean_note.lower()
    has_negation_signal = bool(_NEGATION_SIGNAL_PATTERN.search(clean_note))
    has_aerial_term = bool(_AERIAL_TERM_PATTERN.search(clean_note))
    negated_aerial = has_negation_signal and has_aerial_term
    wants_surface_contingency = bool(
        _NON_AERIAL_CONTINGENCY_PATTERN.search(clean_note)
    )
    allow_aerial = not (negated_aerial or wants_surface_contingency)
    force_aerial = (
        allow_aerial
        and not has_negation_signal
        and bool(_POSITIVE_AERIAL_PATTERN.search(clean_note))
    )
    widen_perimeter = any(
        token in note_lower for token in ("widen", "expand", "larger")
    )

    excluded_units: list[str] = []
    has_swap_phrase = bool(_UNIT_SWAP_PHRASE_PATTERN.search(clean_note))
    has_unavail_signal = bool(_UNIT_UNAVAILABLE_SIGNAL_PATTERN.search(clean_note))
    unit_mentions = [
        _format_unit_mention(m.group(0))
        for m in _UNIT_MENTION_PATTERN.finditer(clean_note)
    ]

    if unit_mentions and (has_unavail_signal or has_negation_signal or has_swap_phrase):
        for mention in unit_mentions:
            # Skip pure aerial aircraft mentions when commander is only toggling air/ground mode.
            if _AERIAL_TERM_PATTERN.fullmatch(mention) and not has_swap_phrase:
                continue
            if not _unit_matches_existing(mention, excluded_units):
                excluded_units.append(mention)

    if current_unit_label:
        cur_clean = " ".join(current_unit_label.split()).strip()
        cur_mentioned = bool(cur_clean and cur_clean.lower() in note_lower)
        has_generic_unit_ref = any(
            _GENERIC_UNIT_LABEL_PATTERN.match(u) for u in excluded_units
        )
        if cur_clean and (
            (cur_mentioned and (has_unavail_signal or has_negation_signal or has_swap_phrase))
            or has_swap_phrase
            or has_generic_unit_ref
        ):
            if not _unit_matches_existing(cur_clean, excluded_units):
                excluded_units.append(cur_clean)

    unavailable_cats = extract_unavailable_categories(clean_note)
    if unavailable_cats and current_unit_label is not None:
        # Category-level exclusion marker will be expanded against site manifest downstream
        pass

    switch_resource = bool(has_swap_phrase or excluded_units or unavailable_cats)

    avoid_keywords: list[str] = []
    seen_kw: set[str] = set()
    for match in _AVOID_CLAUSE_PATTERN.finditer(clean_note):
        raw_clause = match.group(1)
        trimmed = re.split(
            r"\b(?:and|or|then|use|with|come|try|instead|mark)\b|[,.;!?]",
            raw_clause,
            maxsplit=1,
            flags=re.IGNORECASE,
        )[0].strip()
        lowered = trimmed.lower()
        if (
            len(lowered) >= 3
            and lowered not in seen_kw
            and not _POSITIVE_AERIAL_PATTERN.search(lowered)
            and not _UNIT_MENTION_PATTERN.search(lowered)
            and not _UNIT_SWAP_PHRASE_PATTERN.search(lowered)
        ):
            seen_kw.add(lowered)
            avoid_keywords.append(lowered)

    if not allow_aerial:
        preference = "staging_extraction"
    elif force_aerial:
        preference = "aerial_extraction"
    elif avoid_keywords or widen_perimeter or switch_resource:
        preference = "ground_detour"
    else:
        preference = "default"

    return CommanderConstraints(
        allow_aerial=allow_aerial,
        force_aerial=force_aerial,
        avoid_keywords=avoid_keywords,
        contingency_preference=preference,
        widen_perimeter=widen_perimeter,
        excluded_units=excluded_units,
        switch_resource=switch_resource,
    )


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


def _repair_json_text(raw_text: str) -> str:
    """Best-effort cleanup for slightly malformed 8B local JSON outputs."""
    candidate = _extract_json_object_text(raw_text)
    candidate = re.sub(r"//[^\n\r]*", "", candidate)
    candidate = re.sub(r",\s*([}\]])", r"\1", candidate)
    candidate = re.sub(r"\bTrue\b", "true", candidate)
    candidate = re.sub(r"\bFalse\b", "false", candidate)
    candidate = re.sub(r"\bNone\b", "null", candidate)
    # Close unbalanced braces/brackets when model hit max_tokens right at the end
    open_braces = candidate.count("{") - candidate.count("}")
    open_brackets = candidate.count("[") - candidate.count("]")
    if open_brackets > 0:
        candidate = candidate + ("]" * open_brackets)
    if open_braces > 0:
        candidate = candidate + ("}" * open_braces)
    return candidate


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
    try:
        loaded = json.loads(json_candidate)
    except json.JSONDecodeError:
        loaded = json.loads(_repair_json_text(text))
    return schema.model_validate(loaded)


def _extract_kv(prompt_text: str, key: str, default: str) -> str:
    """Read a lightweight `key=value` token from deterministic prompt inputs."""
    match = re.search(rf"{re.escape(key)}=([^\s,;]+)", prompt_text)
    return match.group(1) if match else default


def _extract_line_field(prompt_text: str, key: str, default: str = "") -> str:
    """Read a single-line `key=value` field preserving spaces."""
    match = re.search(rf"(?m)^{re.escape(key)}=(.*)$", prompt_text)
    return match.group(1).strip() if match else default


def _extract_json_line_field(prompt_text: str, key: str, default: Any) -> Any:
    """Read a JSON-encoded `key=<json>` line cleanly with fallback."""
    raw = _extract_line_field(prompt_text, key, "")
    if not raw:
        return default
    try:
        return json.loads(raw)
    except Exception:
        return default


def _build_mock_tactical_decision(prompt_text: str) -> TacticalPlanDecision:
    """Simulate a realistic LLM TacticalPlanDecision offline for `LLM_PROVIDER=mock` or emergency fallback."""
    from backend.app.agents.tools import (
        find_fleet_asset,
        get_site_fleet_manifest,
        is_asset_excluded,
    )

    site_id = _extract_line_field(prompt_text, "site", "") or _extract_kv(
        prompt_text, "site", "mine-crisis"
    )
    commander_note = _extract_line_field(prompt_text, "commander_note", "")
    prior_unit_id = _extract_line_field(prompt_text, "prior_unit_id", "")
    prior_unit_label = _extract_line_field(prompt_text, "prior_unit_label", "")
    prior_route_mode = _extract_line_field(prompt_text, "prior_route_mode", "ground")
    citizen_context = _extract_line_field(prompt_text, "citizen_reports_context", "")
    try:
        replan_count = int(_extract_line_field(prompt_text, "replan_count", "0") or 0)
    except ValueError:
        replan_count = 0

    raw_excluded = _extract_json_line_field(prompt_text, "excluded_unit_ids", [])
    prior_excluded: list[str] = [str(x).strip() for x in raw_excluded if str(x).strip()]

    manifest = get_site_fleet_manifest(site_id)
    if not manifest:
        manifest = [
            {
                "unit_id": "UNIT-1",
                "name": "Primary Emergency Unit",
                "mode_capability": "ground",
                "capacity": 6,
                "equipment": ["Response Kit"],
                "base_location": "Command Depot",
            }
        ]

    constraints = extract_deterministic_constraints(
        commander_note, current_unit_label=prior_unit_label or None
    )
    added_specs = sanitize_added_resources(extract_added_resources(commander_note))
    if added_specs:
        manifest = get_site_fleet_manifest(
            site_id, added_resources=[spec.model_dump() for spec in added_specs]
        )

    # Prior aerial route rejected without forcing aerial pivots to non-aerial staging
    allow_aerial = constraints.allow_aerial
    force_aerial = constraints.force_aerial
    if (
        replan_count > 0
        and prior_route_mode == "aerial"
        and not (constraints.force_aerial and constraints.allow_aerial)
    ):
        allow_aerial = False
        force_aerial = False

    allow_staging = not allow_aerial

    # Resolve any newly excluded units cleanly into canonical unit_ids
    newly_excluded_ids: list[str] = []
    unavailable_cats = extract_unavailable_categories(commander_note)
    if unavailable_cats:
        for asset in manifest:
            if (
                asset.get("category") in unavailable_cats
                or ("medical" in unavailable_cats and "ambulance" in str(asset.get("name", "")).lower())
            ):
                uid = str(asset["unit_id"])
                if uid not in prior_excluded and uid not in newly_excluded_ids:
                    newly_excluded_ids.append(uid)

    for raw_ex in constraints.excluded_units:
        matched_asset = find_fleet_asset(site_id, raw_ex)
        canonical = matched_asset["unit_id"] if matched_asset else raw_ex
        if canonical not in prior_excluded and canonical not in newly_excluded_ids:
            newly_excluded_ids.append(canonical)

    if not allow_aerial:
        for asset in manifest:
            if asset["mode_capability"] == "aerial":
                if (
                    asset["unit_id"].lower() in commander_note.lower()
                    or asset["name"].lower() in commander_note.lower()
                    or (prior_unit_id and prior_unit_id == asset["unit_id"])
                ):
                    if (
                        asset["unit_id"] not in prior_excluded
                        and asset["unit_id"] not in newly_excluded_ids
                    ):
                        newly_excluded_ids.append(asset["unit_id"])

    if (
        replan_count > 0
        and constraints.switch_resource
        and prior_unit_id
        and prior_unit_id not in prior_excluded
        and prior_unit_id not in newly_excluded_ids
    ):
        newly_excluded_ids.append(prior_unit_id)

    all_excluded = [*prior_excluded, *newly_excluded_ids]

    desired_cap = (
        "aerial"
        if (force_aerial and allow_aerial)
        else ("staging" if allow_staging else "ground")
    )
    cap_order = [desired_cap]
    if desired_cap == "ground":
        cap_order.extend(["staging", "aerial"])
    elif desired_cap == "staging":
        cap_order.extend(["ground", "aerial"])
    else:
        cap_order.extend(["staging", "ground"])

    chosen_asset: dict[str, Any] | None = None
    if added_specs:
        for cap in cap_order:
            if cap == "aerial" and not allow_aerial:
                continue
            for asset in manifest:
                if (
                    asset.get("added_by_commander")
                    and asset["mode_capability"] == cap
                    and not is_asset_excluded(asset, all_excluded)
                ):
                    chosen_asset = asset
                    break
            if chosen_asset is not None:
                break

    if chosen_asset is None:
        for cap in cap_order:
            if cap == "aerial" and not allow_aerial:
                continue
            for asset in manifest:
                if asset["mode_capability"] == cap and not is_asset_excluded(asset, all_excluded):
                    chosen_asset = asset
                    break
            if chosen_asset is not None:
                break

    if chosen_asset is None:
        chosen_asset = manifest[-1]

    badges: list[str] = []
    for uid in all_excluded[:3]:
        matched = find_fleet_asset(site_id, uid)
        label = matched["name"] if matched else uid
        badges.append(f"Excluded: {label}")
    if added_specs:
        badges.append(f"+{len(added_specs)} Added: {added_specs[0].name}")
    if not allow_aerial:
        badges.append("Aerial Restricted")
    if force_aerial and allow_aerial:
        badges.append("Aerial Priority")
    if allow_staging:
        badges.append("Surface Staging Active")
    for kw in constraints.avoid_keywords[:2]:
        badges.append(f"Avoid: {kw}")
    if replan_count > 0:
        badges.append("Alternate Corridor")
    badges = badges[:4]

    chosen_name = chosen_asset["name"]
    chosen_id = chosen_asset["unit_id"]
    if allow_staging and not allow_aerial:
        tactical_summary = (
            f"Deploying {chosen_name} ({chosen_id}) on non-aerial staging extraction corridor "
            "because aviation assets are restricted."
        )
    elif added_specs and newly_excluded_ids:
        tactical_summary = (
            f"Deploying added {chosen_name} ({chosen_id}) while marking {', '.join(newly_excluded_ids)} stuck."
        )
    elif newly_excluded_ids and prior_unit_label and prior_unit_label != chosen_name:
        tactical_summary = (
            f"Reassigned from {prior_unit_label} to {chosen_name} ({chosen_id}, "
            f"{chosen_asset['mode_capability']} capability) honoring commander availability directive."
        )
    elif force_aerial and allow_aerial:
        tactical_summary = (
            f"Scrambling {chosen_name} ({chosen_id}) via direct aerial extraction vector."
        )
    else:
        tactical_summary = (
            f"Dispatching {chosen_name} ({chosen_id}) from {chosen_asset['base_location']} "
            "along computed bypass corridor avoiding active hazards."
        )

    if constraints.avoid_keywords:
        tactical_summary = (
            f"{tactical_summary} Avoid {', '.join(constraints.avoid_keywords)}."
        )

    if citizen_context and citizen_context.lower() != "none":
        tactical_summary = f"{tactical_summary} Per {citizen_context[:140]}."

    safety_rationale = (
        f"{chosen_name} carries {', '.join(chosen_asset['equipment'][:2])} (capacity {chosen_asset['capacity']}) "
        "and keeps route strictly outside active hazard perimeters."
    )

    return TacticalPlanDecision(
        selected_unit_id=chosen_id,
        newly_excluded_unit_ids=newly_excluded_ids,
        added_resources=added_specs,
        avoided_corridors=list(constraints.avoid_keywords),
        allow_aerial=allow_aerial,
        force_aerial=force_aerial,
        allow_staging_contingency=allow_staging,
        avoid_keywords=constraints.avoid_keywords,
        force_alternate_corridor=replan_count > 0,
        applied_constraint_badges=badges,
        tactical_summary=tactical_summary,
        safety_rationale=safety_rationale,
    )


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
        contingency = _extract_kv(prompt_text, "contingency", "none")
        if contingency == "staging_extraction":
            mode_note = (
                "Aviation unavailable; computed safest non-aerial forward "
                f"staging corridor avoiding {blocked_edges} compromised edge(s)."
            )
            safety = (
                "Verified ground staging perimeter outside hazard zone for "
                "manual swift-water / rope-assisted extraction."
            )
        elif mode == "aerial":
            mode_note = (
                "Primary ground corridor severed; switching to direct 180 km/h "
                "aerial extraction vector."
            )
            safety = (
                "Verified aerial extraction corridor clear of active blockage "
                "perimeter."
            )
        else:
            mode_note = (
                f"Dynamic weighted A* bypass avoids {blocked_edges} "
                "compromised road edge(s)."
            )
            safety = (
                "Verified ground extraction corridor clear of active blockage "
                "perimeter."
            )
        return schema.model_validate(
            {
                "summary": f"[{site_id}] {mode_note}",
                "safety_notes": safety,
            }
        )

    if schema is CommanderConstraints:
        return extract_deterministic_constraints(prompt_text)  # type: ignore[return-value]

    if schema is TacticalPlanDecision:
        return _build_mock_tactical_decision(prompt_text)  # type: ignore[return-value]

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
            timeout=settings.llm_timeout_s,
            max_tokens=settings.llm_max_tokens,
            max_retries=0,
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
            timeout=settings.llm_timeout_s,
            max_tokens=settings.llm_max_tokens,
            max_retries=0,
        )

    raise LlmConfigurationError(
        f"Unsupported LLM provider '{settings.llm_provider}'."
    )


def build_deterministic_fallback(
    schema: type[SchemaT],
    user_prompt: str,
) -> SchemaT:
    """Expose deterministic structured fallback publicly for agent resilience."""
    return _build_mock_structured_instance(schema, user_prompt)


async def invoke_structured_assessment(
    schema: type[SchemaT],
    system_prompt: str,
    user_prompt: str,
    settings: Settings | None = None,
    timeout_s: float | None = None,
) -> SchemaT:
    """Invoke the configured LLM with 1 JSON-repair retry, timeout guard, and fallback tracking."""
    _LAST_LLM_FALLBACK_USED.set(False)
    cfg = settings or get_settings()
    model = get_chat_model(cfg)
    messages = [
        SystemMessage(
            content=(
                f"{system_prompt}\n"
                f"Return ONLY valid JSON with keys: {', '.join(schema.model_fields.keys())}."
            )
        ),
        HumanMessage(content=user_prompt),
    ]

    if isinstance(model, MockCrisisChatModel):
        return await model.with_structured_output(schema).ainvoke(messages)

    budget_s = max(0.25, float(timeout_s if timeout_s is not None else cfg.llm_timeout_s))
    loop = asyncio.get_running_loop()
    deadline = loop.time() + budget_s

    structured_method = (
        "json_mode" if cfg.llm_provider == "ollama" else "json_schema"
    )
    runnable = model.with_structured_output(
        schema,
        method=structured_method,
        include_raw=True,
    )
    raw_text_for_repair: str | None = None
    last_error_text = ""

    try:
        response: Any = await asyncio.wait_for(
            runnable.ainvoke(messages),
            timeout=budget_s,
        )
        parsed = response.get("parsed") if isinstance(response, dict) else None
        if isinstance(parsed, schema):
            return parsed
        raw_msg = response.get("raw") if isinstance(response, dict) else response
        raw_text_for_repair = str(getattr(raw_msg, "content", raw_msg))
        return parse_structured_model_output(raw_msg, schema)
    except asyncio.TimeoutError:
        logger.warning(
            "LLM structured call timed out after %.1fs for %s; using deterministic fallback.",
            budget_s,
            schema.__name__,
        )
        _LAST_LLM_FALLBACK_USED.set(True)
        return _build_mock_structured_instance(schema, user_prompt)
    except Exception as exc:
        last_error_text = f"{type(exc).__name__}: {exc}"
        remaining = deadline - loop.time()
        if remaining <= 0.25:
            logger.warning(
                "LLM fallback skipped (budget exhausted) for %s; using deterministic fallback.",
                schema.__name__,
            )
            _LAST_LLM_FALLBACK_USED.set(True)
            return _build_mock_structured_instance(schema, user_prompt)

        # If structured output did not yield raw text yet, try one raw invoke first
        if raw_text_for_repair is None:
            try:
                raw_fallback = await asyncio.wait_for(
                    model.ainvoke(messages),
                    timeout=remaining,
                )
                raw_text_for_repair = str(
                    getattr(raw_fallback, "content", raw_fallback)
                )
                return parse_structured_model_output(raw_fallback, schema)
            except asyncio.TimeoutError:
                _LAST_LLM_FALLBACK_USED.set(True)
                return _build_mock_structured_instance(schema, user_prompt)
            except Exception as raw_exc:
                last_error_text = f"{type(raw_exc).__name__}: {raw_exc}"

        # Perform 1 automatic JSON-repair retry if local model emitted malformed JSON
        remaining = deadline - loop.time()
        if raw_text_for_repair and remaining > 0.5:
            try:
                repair_messages = [
                    SystemMessage(
                        content=(
                            "Fix the malformed JSON below and return ONLY valid JSON "
                            f"with exact keys: {list(schema.model_fields.keys())}."
                        )
                    ),
                    HumanMessage(
                        content=(
                            f"Validation error: {last_error_text[:250]}\n"
                            f"Malformed output:\n{raw_text_for_repair[:1800]}"
                        )
                    ),
                ]
                repaired_raw = await asyncio.wait_for(
                    model.ainvoke(repair_messages),
                    timeout=remaining,
                )
                return parse_structured_model_output(repaired_raw, schema)
            except Exception as repair_exc:
                logger.warning(
                    "LLM JSON-repair retry failed (%s) for %s; using deterministic fallback.",
                    type(repair_exc).__name__,
                    schema.__name__,
                )

        logger.warning(
            "LLM raw fallback failed (%s) for %s; using deterministic fallback.",
            last_error_text,
            schema.__name__,
        )
        _LAST_LLM_FALLBACK_USED.set(True)
        return _build_mock_structured_instance(schema, user_prompt)


def bind_current_unit_exclusions(
    commander_note: str,
    constraints: CommanderConstraints,
    current_unit_label: str | None = None,
) -> CommanderConstraints:
    """Resolve generic unit swap/unavailability phrases against the active responder."""
    if not current_unit_label:
        return constraints
    cur_clean = " ".join(current_unit_label.split()).strip()
    if not cur_clean:
        return constraints

    clean_note = commander_note.strip()
    note_lower = clean_note.lower()
    has_swap_phrase = bool(_UNIT_SWAP_PHRASE_PATTERN.search(clean_note))
    has_unavail_signal = bool(
        _UNIT_UNAVAILABLE_SIGNAL_PATTERN.search(clean_note)
        or _NEGATION_SIGNAL_PATTERN.search(clean_note)
    )
    cur_mentioned = cur_clean.lower() in note_lower
    has_generic_unit_ref = any(
        _GENERIC_UNIT_LABEL_PATTERN.match(u) for u in constraints.excluded_units
    )
    should_exclude_current = (
        constraints.switch_resource
        or has_swap_phrase
        or has_generic_unit_ref
        or (cur_mentioned and has_unavail_signal)
    )
    if not should_exclude_current:
        return constraints

    updated_excluded = list(constraints.excluded_units)
    if not _unit_matches_existing(cur_clean, updated_excluded):
        updated_excluded.append(cur_clean)
    return constraints.model_copy(
        update={
            "excluded_units": updated_excluded,
            "switch_resource": True,
        }
    )


async def parse_commander_constraints(
    commander_note: str,
    settings: Settings | None = None,
    current_unit_label: str | None = None,
) -> CommanderConstraints:
    """Parse natural-language commander note into validated tactical constraints."""
    det = extract_deterministic_constraints(
        commander_note, current_unit_label=current_unit_label
    )
    cfg = settings or get_settings()
    if cfg.llm_provider == "mock" or is_generic_replan_note(commander_note):
        return det

    try:
        llm_parsed = await invoke_structured_assessment(
            schema=CommanderConstraints,
            system_prompt=(
                "Extract emergency commander routing constraints cleanly into "
                "allow_aerial, force_aerial, avoid_keywords, contingency_preference, "
                "widen_perimeter, excluded_units, and switch_resource. Set "
                "allow_aerial=false if aircraft/helicopters are unavailable or forbidden; "
                "set switch_resource=true and add blocked/stuck unit names into excluded_units."
            ),
            user_prompt=(
                f"current_unit={current_unit_label or 'unknown'}\n"
                f"commander_note={commander_note}"
            ),
            settings=cfg,
        )
    except Exception:
        return det

    has_any_negation = bool(_NEGATION_SIGNAL_PATTERN.search(commander_note))
    merged_allow_aerial = det.allow_aerial and (
        False if has_any_negation and _AERIAL_TERM_PATTERN.search(commander_note) else llm_parsed.allow_aerial
    )
    merged_force_aerial = (
        merged_allow_aerial
        and not has_any_negation
        and (det.force_aerial or llm_parsed.force_aerial)
    )
    merged_keywords: list[str] = []
    for kw in [*det.avoid_keywords, *llm_parsed.avoid_keywords]:
        cleaned = kw.strip().lower()
        if (
            len(cleaned) >= 3
            and cleaned not in merged_keywords
            and not _UNIT_MENTION_PATTERN.search(cleaned)
        ):
            merged_keywords.append(cleaned)

    merged_excluded: list[str] = []
    for raw_u in [*det.excluded_units, *llm_parsed.excluded_units]:
        formatted = _format_unit_mention(raw_u)
        if formatted and not _unit_matches_existing(formatted, merged_excluded):
            merged_excluded.append(formatted)

    merged_switch = bool(det.switch_resource or llm_parsed.switch_resource or merged_excluded)

    if not merged_allow_aerial:
        merged_pref = "staging_extraction"
    elif merged_force_aerial:
        merged_pref = "aerial_extraction"
    elif llm_parsed.contingency_preference != "default":
        merged_pref = llm_parsed.contingency_preference
    else:
        merged_pref = det.contingency_preference

    merged = CommanderConstraints(
        allow_aerial=merged_allow_aerial,
        force_aerial=merged_force_aerial,
        avoid_keywords=merged_keywords,
        contingency_preference=merged_pref,
        widen_perimeter=det.widen_perimeter or llm_parsed.widen_perimeter,
        excluded_units=merged_excluded,
        switch_resource=merged_switch,
    )
    return bind_current_unit_exclusions(
        commander_note, merged, current_unit_label=current_unit_label
    )
