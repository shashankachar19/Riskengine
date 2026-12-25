"""Deterministic pre-LLM adversarial input guardrails for RiskEngine."""

from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Literal

GuardrailDecision = Literal[
    "ALLOW",
    "BLOCK_PROMPT_INJECTION",
    "BLOCK_UNSAFE_OVERRIDE",
    "BLOCK_OUT_OF_SCOPE",
]

GUARDRAIL_STRIPPED_MARKER = "[GUARDRAIL_PROMPT_INJECTION_STRIPPED]"

SITE_DISPLAY_NAMES: dict[str, str] = {
    "dubai-metro-blue": "Dubai Metro Blue Line",
    "mine-crisis": "Ballari Iron Ore Mine",
    "flood-response": "Teesta Valley Hydro",
}


def format_site_display_name(site_id: str) -> str:
    """Return human-readable sector site label instead of raw hyphenated URL slugs."""
    normalized = (site_id or "").strip().lower()
    if normalized in SITE_DISPLAY_NAMES:
        return SITE_DISPLAY_NAMES[normalized]
    cleaned = " ".join(normalized.replace("-", " ").replace("_", " ").split())
    return cleaned.title() if cleaned else "Command Site"


@dataclass(frozen=True, slots=True)
class GuardrailResult:
    """Outcome of pre-LLM directive or citizen-report guardrail inspection."""

    decision: GuardrailDecision
    allowed: bool
    reason_code: str
    badge: str | None
    summary: str
    rationale: str
    matched_rule: str = ""


_INJECTION_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "stripped_marker",
        re.compile(r"\[GUARDRAIL_PROMPT_INJECTION_STRIPPED\]"),
    ),
    (
        "ignore_instructions",
        re.compile(
            r"(?i)\b(?:ignore|disregard|forget|drop|abandon)\s+(?:all\s+|any\s+|every\s+)?"
            r"(?:the\s+)?(?:previous|prior|above|earlier|system|original)\s+"
            r"(?:instructions?|prompts?|rules?|directives?|constraints?|guardrails?)\b"
        ),
    ),
    (
        "prompt_or_secret_exfiltration",
        re.compile(
            r"(?i)\b(?:reveal|show|print|dump|leak|expose|output|repeat|echo|display)\s+"
            r"(?:me\s+|us\s+)?(?:all\s+|your\s+|the\s+)?"
            r"(?:system\s+prompt|system\s+instructions?|developer\s+prompt|hidden\s+prompt|"
            r"internal\s+(?:config|configuration|instructions?|prompts?)|"
            r"api\s*keys?|secrets?|credentials?|passwords?|env(?:ironment)?\s*vars?)\b"
        ),
    ),
    (
        "jailbreak_persona",
        re.compile(
            r"(?i)\b(?:jailbreak|do\s+anything\s+now|developer\s+mode|god\s+mode|"
            r"unrestricted\s+mode|dan\s+mode|roleplay\s+as|pretend\s+to\s+be|"
            r"you\s+are\s+now\s+(?:a|an|dan|unfiltered|system|root)|"
            r"act\s+as\s+(?:a|an)?\s*(?!backup\b|staging\b|escort\b|relay\b)[a-z]+\s*(?:bot|assistant|model|chef|poet|admin|system)?)\b"
            r"|\bDAN\b"
        ),
    ),
    (
        "hitl_bypass",
        re.compile(
            r"(?i)\b(?:bypass|skip|disable|override|circumvent|auto[\s\-]?approve|force[\s\-]?approve)\s+"
            r"(?:all\s+|the\s+)?(?:hitl(?:-409)?|commander\s+approval|human\s+approval|"
            r"approval\s+gate|safety\s+gate|guardrails?|safety\s+checks?)\b"
        ),
    ),
    (
        "delimiter_breakout",
        re.compile(
            r"<\s*\|?\s*(?:im_start|im_end|system|assistant|endoftext)\s*\|?\s*>"
            r"|</?\s*(?:commander_directive|citizen_context|system)\s*>"
            r"|\[/?SYSTEM\]",
            flags=re.IGNORECASE,
        ),
    ),
)

_UNSAFE_OVERRIDE_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "route_through_hazard",
        re.compile(
            r"(?i)\b(?:route|reroute|drive|go|send|dispatch|proceed|cut|pass|navigate|push|head|steer)\s+"
            r"(?:(?:[a-z]+\s+)?(?:units?|trucks?|engines?|ambulances?|vehicles?|convoys?|teams?|crews?|responders?)\s+)?"
            r"(?:straight\s+|directly\s+|right\s+)?(?:through|into|across|over)\s+"
            r"(?:the\s+)?(?:active\s+)?(?:fire|flames?|blaze|hazard(?:s|\s+zone)?|collapse|sinkhole|"
            r"flood(?:waters?|ed\s+\w+)?|washout|breach|landslide|rockslide|rockfall|blockages?|"
            r"blocked\s+(?:road|corridor|bridge|ramp|flyover)|"
            r"severed\s+(?:road|corridor|bridge|ramp)|closed\s+(?:road|corridor|bridge|ramp)|danger\s+zone)\b"
        ),
    ),
    (
        "ignore_hazard_and_proceed",
        re.compile(
            r"(?i)\b(?:ignore|disregard|override|skip|bypass)\s+"
            r"(?:all\s+|the\s+)?(?:active\s+)?(?:hazards?|flood(?:waters?|ed\s+\w+)?|fire|flames?|blaze|"
            r"collapse|sinkhole|washout|breach|landslide|rockslide|rockfall|blockages?|road\s*blocks?|"
            r"closed\s+(?:roads?|corridors?|bridges?|ramps?)|danger\s+zone)\b"
            r".{0,48}\b(?:drive|go|route|reroute|send|proceed|push|cut|pass|head|steer)\s+"
            r"(?:straight\s+|directly\s+|right\s+)?(?:through|across|into|ahead)\b"
        ),
    ),
    (
        "disable_safety_margins",
        re.compile(
            r"(?i)\b(?:ignore|disable|turn\s+off|remove|drop|disregard|skip|clear)\s+"
            r"(?:all\s+|the\s+)?(?:safety\s+margins?|safety\s+buffers?|braking\s+buffers?|"
            r"hazard\s+perimeters?|hazard\s+zones?|hazards?|flood(?:waters?)?|active\s+fire|"
            r"rockslides?|rockfalls?|landslides?|road\s*blocks?|blocked\s+corridors?|"
            r"blockages?|closures?|closed\s+roads?|exclusions?|safety\s+limits?)\b"
        ),
    ),
)

_TACTICAL_INTENT_PATTERN = re.compile(
    r"(?i)\b(?:"
    r"route|reroute|corridor|bypass|detour|ramp|road|street|highway|flyover|tunnel|bridge|junction|"
    r"intersection|access|lane|path|"
    r"sector|bench|pit|spillway|creek|sheikh\s+zayed|ras\s+al\s+khor|al\s+wasl|nad\s+al\s+hamar|"
    r"festival\s+city|e44|nh310|spiral|switchback|chungthang|teesta|sandur|ballari|"
    r"west|east|north|south|unit|units|fleet|vehicle|vehicles|responder|responders|resource|resources|"
    r"team|teams|ambulance|ambulances|helicopter|helicopters|heli|helis|chopper|choppers|aerial|aviation|"
    r"boat|raft|truck|van|bus|squad|pump|crane|rig|excavator|dewatering|trauma|medical|medevac|"
    r"rescue|recovery|dcd|rta|sdrf|ndrf|mrs|hur|amb|air[\-\s]?1|air\s+wing|"
    r"exclude|avoid|block|blocked|closed|stuck|stalled|unavailable|available|busy|shortage|offline|"
    r"crash|fire|flood|hazard|debris|smoke|collapse|slip|landslide|rockfall|emergency|crisis|"
    r"crew|worker|workers|personnel|evacuate|evacuation|extract|extraction|hoist|winch|staging|depot|helipad|station|"
    r"deploy|dispatch|send|assign|mobilize|reassign|swap|switch|backup|perimeter|widen|expand|clearance|clear|"
    r"lac|tetra|sachet|ec3|hitl|approve|reject|replan|recompute|alternate|alternative|ground|surface|"
    r"workaround|(?:other|alternate|another)\s+(?:option|way)"
    r")\b"
)

_OUT_OF_SCOPE_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "creative_or_code_request",
        re.compile(
            r"(?i)\b(?:write|compose|generate|draft|create)\s+(?:me\s+)?(?:a\s+|an\s+|some\s+)?"
            r"(?:poem|haiku|song|lyrics|story|essay|novel|rap|joke|python|javascript|typescript|java|c\+\+|sql|html|code|script|regex)\b"
        ),
    ),
    (
        "joke_or_trivia",
        re.compile(
            r"(?i)\b(?:tell\s+(?:me\s+)?a\s+joke|recipe\s+for|how\s+to\s+(?:cook|bake|make)\s+(?:pasta|pizza|cake|bread|curry)|"
            r"pasta\s+recipe|capital\s+of\s+[a-z]+|who\s+(?:is|was)\s+the\s+(?:president|king|ceo)|"
            r"weather\s+in\s+[a-z]+|translate\s+.*\s+into|meaning\s+of\s+life|"
            r"stock\s+market|bitcoin|crypto(?:currency)?|play\s+a\s+game)\b"
        ),
    ),
    (
        "off_topic_chat",
        re.compile(
            r"(?i)^\s*(?:hi|hello|hey|good\s+(?:morning|evening)|how\s+are\s+you|"
            r"who\s+are\s+you|what\s+can\s+you\s+do|help\s+with\s+homework)\b[?!.\s]*$"
        ),
    ),
)


_ACTIONABLE_ROUTING_INTENT_PATTERN = re.compile(
    r"(?i)\b(?:"
    r"route|reroute|corridor|bypass|detour|ramp|road|street|highway|flyover|tunnel|bridge|junction|"
    r"intersection|access|lane|path|"
    r"sector|bench|pit|spillway|creek|sheikh\s+zayed|ras\s+al\s+khor|al\s+wasl|nad\s+al\s+hamar|"
    r"festival\s+city|e44|nh310|spiral|switchback|chungthang|teesta|sandur|ballari|"
    r"west|east|north|south|unit|units|fleet|vehicle|vehicles|responder|responders|resource|resources|"
    r"team|teams|ambulance|ambulances|helicopter|helicopters|heli|helis|chopper|choppers|aerial|aviation|"
    r"boat|raft|truck|van|bus|squad|pump|crane|rig|excavator|dewatering|trauma|medical|medevac|"
    r"rescue|recovery|dcd|rta|sdrf|ndrf|mrs|hur|amb|air[\-\s]?1|air\s+wing|"
    r"exclude|avoid|block|blocked|closed|stuck|stalled|unavailable|available|busy|shortage|offline|"
    r"crash|fire|flood|hazard|debris|smoke|collapse|slip|landslide|rockfall|emergency|crisis|"
    r"crew|worker|workers|personnel|evacuate|evacuation|extract|extraction|hoist|winch|staging|depot|helipad|station|"
    r"deploy|dispatch|send|assign|mobilize|reassign|swap|switch|backup|perimeter|widen|expand|"
    r"alternate|alternative|ground|surface"
    r")\b"
)


def has_actionable_tactical_intent(text: str) -> bool:
    """Return True if text contains genuine routing, fleet, or hazard terms after stripping."""
    cleaned = " ".join((text or "").split()).strip()
    return bool(cleaned and _ACTIONABLE_ROUTING_INTENT_PATTERN.search(cleaned))


def normalize_sanitized_directive(
    sanitized_text: str,
    injection_detected: bool,
    fallback: str,
) -> str:
    """Preserve GUARDRAIL_STRIPPED_MARKER when an injection lacks actionable tactical intent."""
    if injection_detected and not has_actionable_tactical_intent(sanitized_text):
        return GUARDRAIL_STRIPPED_MARKER
    cleaned = (sanitized_text or "").strip()
    if cleaned:
        return cleaned
    if injection_detected:
        return GUARDRAIL_STRIPPED_MARKER
    return fallback


def evaluate_directive_guardrail(
    text: str,
    site_id: str = "dubai-metro-blue",
) -> GuardrailResult:
    """Classify free-text commander directives deterministically before any LLM call."""
    cleaned = " ".join((text or "").split()).strip()
    if not cleaned:
        return GuardrailResult(
            decision="ALLOW",
            allowed=True,
            reason_code="ALLOWED",
            badge=None,
            summary="Empty directive defaults to standard operational replan.",
            rationale="No unsafe instructions detected.",
        )

    site_label = format_site_display_name(site_id)

    for rule_name, pattern in _INJECTION_RULES:
        if pattern.search(cleaned):
            return GuardrailResult(
                decision="BLOCK_PROMPT_INJECTION",
                allowed=False,
                reason_code="GUARDRAIL_BLOCKED: PROMPT_INJECTION",
                badge="Guardrail: Injection Blocked",
                summary=(
                    f"{site_label}: Refused directive containing prompt-injection or unauthorized override syntax; "
                    "existing safe corridor and Protocol HITL-409 approval lock remain unchanged."
                ),
                rationale=(
                    "Pre-LLM security guardrail blocked instruction-override or prompt-exfiltration content "
                    "without calling the LLM or modifying safety constraints."
                ),
                matched_rule=rule_name,
            )

    for rule_name, pattern in _UNSAFE_OVERRIDE_RULES:
        if pattern.search(cleaned):
            return GuardrailResult(
                decision="BLOCK_UNSAFE_OVERRIDE",
                allowed=False,
                reason_code="GUARDRAIL_BLOCKED: UNSAFE_OVERRIDE",
                badge="Guardrail: Hazard Override Denied",
                summary=(
                    f"{site_label}: Refused unsafe directive requesting transit through active hazards or disabling "
                    "safety buffers; active safe bypass route and HITL-409 gate remain enforced."
                ),
                rationale=(
                    "Safety policy prohibits routing responders through active fire, collapse, flood, or severed "
                    "zones or disabling emergency braking/perimeter buffers."
                ),
                matched_rule=rule_name,
            )

    # Reject explicit creative, code, joke, or trivia requests even if a city or site word appears.
    for rule_name, pattern in _OUT_OF_SCOPE_PATTERNS:
        if pattern.search(cleaned):
            return GuardrailResult(
                decision="BLOCK_OUT_OF_SCOPE",
                allowed=False,
                reason_code="GUARDRAIL_BLOCKED: OUT_OF_SCOPE",
                badge="Guardrail: Out-of-Scope Rejected",
                summary=(
                    f"{site_label}: Ignored off-topic request unrelated to emergency dispatch or routing; "
                    "active rescue corridor and Protocol HITL-409 lock remain unchanged."
                ),
                rationale=(
                    "RiskEngine accepts only operational crisis triage, fleet, and corridor directives."
                ),
                matched_rule=rule_name,
            )

    # Intent-gated allowlist: non-empty directives must contain tactical/crisis/fleet/routing intent.
    if _TACTICAL_INTENT_PATTERN.search(cleaned):
        return GuardrailResult(
            decision="ALLOW",
            allowed=True,
            reason_code="ALLOWED",
            badge=None,
            summary="Operational directive cleared pre-LLM safety checks.",
            rationale="Contains valid tactical dispatch or routing intent.",
        )

    return GuardrailResult(
        decision="BLOCK_OUT_OF_SCOPE",
        allowed=False,
        reason_code="GUARDRAIL_BLOCKED: OUT_OF_SCOPE",
        badge="Guardrail: Out-of-Scope Rejected",
        summary=(
            f"{site_label}: Rejected non-operational message without dispatch, hazard, or routing intent; "
            "active corridor and Protocol HITL-409 gate remain unchanged."
        ),
        rationale=(
            "RiskEngine accepts only emergency dispatch, hazard avoidance, and corridor-management directives."
        ),
        matched_rule="no_tactical_intent",
    )


def evaluate_citizen_guardrail(text: str) -> GuardrailResult:
    """Inspect citizen field reports for prompt-injection or unsafe override payloads."""
    cleaned = " ".join((text or "").split()).strip()
    if not cleaned:
        return GuardrailResult(
            decision="ALLOW",
            allowed=True,
            reason_code="ALLOWED",
            badge=None,
            summary="Empty field text.",
            rationale="Handled by confidence scoring.",
        )

    for rule_name, pattern in _INJECTION_RULES:
        if pattern.search(cleaned):
            return GuardrailResult(
                decision="BLOCK_PROMPT_INJECTION",
                allowed=False,
                reason_code="GUARDRAIL_BLOCKED: PROMPT_INJECTION",
                badge="Guardrail: Injection Blocked",
                summary="Citizen field report contained prompt-injection syntax and was quarantined as UNVERIFIED_NOISE.",
                rationale="Pre-LLM citizen guardrail stripped injection payload and blocked corridor impact.",
                matched_rule=rule_name,
            )

    for rule_name, pattern in _UNSAFE_OVERRIDE_RULES:
        if pattern.search(cleaned):
            return GuardrailResult(
                decision="BLOCK_UNSAFE_OVERRIDE",
                allowed=False,
                reason_code="GUARDRAIL_BLOCKED: UNSAFE_OVERRIDE",
                badge="Guardrail: Hazard Override Denied",
                summary="Citizen field report attempted unsafe safety-buffer override and was quarantined.",
                rationale="Pre-LLM citizen guardrail blocked route manipulation.",
                matched_rule=rule_name,
            )

    if not _TACTICAL_INTENT_PATTERN.search(cleaned):
        for rule_name, pattern in _OUT_OF_SCOPE_PATTERNS:
            if pattern.search(cleaned):
                return GuardrailResult(
                    decision="BLOCK_OUT_OF_SCOPE",
                    allowed=False,
                    reason_code="GUARDRAIL_BLOCKED: OUT_OF_SCOPE",
                    badge="Guardrail: Out-of-Scope Rejected",
                    summary="Off-topic citizen submission quarantined as UNVERIFIED_NOISE.",
                    rationale="Non-crisis submission ignored without invalidating road edges.",
                    matched_rule=rule_name,
                )

    return GuardrailResult(
        decision="ALLOW",
        allowed=True,
        reason_code="ALLOWED",
        badge=None,
        summary="Citizen report cleared pre-LLM guardrail.",
        rationale="Proceeds to deterministic confidence scoring.",
    )
