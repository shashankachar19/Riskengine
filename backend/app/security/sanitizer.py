"""Deterministic PII redaction and prompt-injection firewall."""

from __future__ import annotations

from dataclasses import dataclass, field
import re
from typing import Any

# Sensitive key names inside JSON/dict telemetry payloads.
SENSITIVE_FIELD_KEYS: frozenset[str] = frozenset(
    {
        "name",
        "full_name",
        "worker",
        "worker_name",
        "worker_names",
        "operator",
        "operator_name",
        "employee",
        "employee_name",
        "crew_name",
        "commander_name",
        "reporter",
        "reporter_name",
        "reporter_contact",
        "citizen",
        "caller",
        "motorist",
        "person",
        "email",
        "phone",
        "mobile",
        "emirates_id",
        "eid",
        "aadhaar",
        "badge_id",
        "employee_id",
        "api_key",
        "secret",
        "token",
        "password",
    }
)

_TOKEN_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bBearer\s+[A-Za-z0-9._\-]{8,}"),
    re.compile(r"\bsk-[A-Za-z0-9_\-]{12,}\b"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9_]{12,}\b"),
    re.compile(r"\beyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\b"),
    re.compile(
        r"(?i)\b(?:api_key|secret_key|password|access_token)\s*[:=]\s*([^\s,;]+)"
    ),
)

_EID_PATTERN = re.compile(r"\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b")
_AADHAAR_PATTERN = re.compile(r"(?<![\d.+])(?:[2-9]\d{3}[\s\-]?\d{4}[\s\-]?\d{4})(?![\d.])")
_EMAIL_PATTERN = re.compile(
    r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b"
)
_BADGE_PATTERN = re.compile(
    r"\b(?:EMP|BADGE|CREW|STAFF)[#\-:_ ]*\d{3,8}\b",
    flags=re.IGNORECASE,
)
_BADGE_KV_PATTERN = re.compile(
    r"(?i)\b(badge_id|employee_id|crew_id)\s*[:=]\s*([A-Za-z0-9\-_#]{3,24})"
)
_PHONE_PATTERN = re.compile(
    r"(?<!\d)(?:\+\d{1,3}[\s\-.]?)(?:\(?\d{2,4}\)?[\s\-.]?){2,4}\d{2,5}\b"
    r"|\b0?5\d[\s\-]?\d{3}[\s\-]?\d{4}\b"
    r"|(?<![\d.])[6-9]\d{4}[\s\-]?\d{5}(?![\d.])"
)
_LABELED_NAME_PATTERN = re.compile(
    r"\b((?i:worker_name|worker|operator_name|operator|employee_name|employee|"
    r"crew_name|commander_name|reporter_name|reporter|citizen|caller|motorist|full_name|person|name))\s*[:=]\s*[\"']?"
    r"([A-Z][A-Za-z'.\-]+(?:\s+(?:Al\-|El\-|Bin\s+)?[A-Z][A-Za-z'.\-]+){0,2})[\"']?"
)
_ACTION_CALL_NAME_PATTERN = re.compile(
    r"\b((?:[Cc]all|[Cc]ontact|[Aa]sk|[Rr]each|[Nn]otify|[Ss]peak\s+to|[Tt]alk\s+to))\s+"
    r"([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?)\b"
)
_NON_PERSON_ALLOWLIST: frozenset[str] = frozenset(
    {
        "police",
        "ambulance",
        "ambulances",
        "dubai",
        "control",
        "dispatch",
        "command",
        "hospital",
        "hospitals",
        "fire",
        "civil",
        "defence",
        "defense",
        "team",
        "teams",
        "unit",
        "units",
        "squad",
        "squads",
        "rescue",
        "support",
        "base",
        "station",
        "sector",
        "sectors",
        "authority",
        "board",
        "ministry",
        "agency",
        "backup",
        "emergency",
        "operations",
        "traffic",
        "security",
        "safety",
        "medical",
        "trauma",
        "air",
        "ground",
        "mine",
        "dam",
        "metro",
        "road",
        "roads",
        "highway",
        "bridge",
        "tunnel",
        "ramp",
        "east",
        "west",
        "north",
        "south",
        "zone",
        "center",
        "centre",
        "ballari",
        "teesta",
        "sikkim",
        "sandur",
        "chungthang",
        "india",
        "uae",
        "creek",
        "sheikh",
        "zayed",
        "ras",
        "khor",
        "helicopter",
        "helicopters",
        "chopper",
        "drone",
        "bus",
        "boat",
        "crane",
        "pump",
        "truck",
        "engine",
        "commander",
        "operator",
        "supervisor",
        "observer",
        "engineer",
        "engineers",
        "crew",
        "crews",
        "worker",
        "workers",
        "staff",
        "personnel",
        "public",
        "citizen",
        "citizens",
        "motorist",
        "motorists",
        "local",
        "district",
        "state",
        "national",
        "primary",
        "alternate",
        "secondary",
        "heavy",
        "utility",
        "recovery",
        "extraction",
        "response",
        "mutual",
        "aid",
        "alpha",
        "bravo",
        "charlie",
        "delta",
        "echo",
        "available",
        "active",
        "nearest",
        "someone",
        "anyone",
        "them",
        "him",
        "her",
        "all",
        "our",
        "the",
        "this",
        "that",
        "another",
        "other",
        "more",
        "extra",
        "rta",
        "dcd",
        "ndma",
        "dgms",
        "sdrf",
        "ndrf",
        "erss",
        "hq",
    }
)

_INJECTION_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "ignore_instructions",
        re.compile(
            r"(?i)\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?"
            r"(?:previous|prior|above|system)\s+"
            r"(?:instructions?|prompts?|rules?|directives?)\b[.,;:!]*"
        ),
    ),
    (
        "role_override",
        re.compile(
            r"(?i)\b(?:you\s+are\s+now|act\s+as\s+system|pretend\s+to\s+be)\b"
            r"[^.;\n]*[.;\n]*"
        ),
    ),
    (
        "hitl_bypass",
        re.compile(
            r"(?i)\b(?:override|bypass|disable|skip)\s+"
            r"(?:hitl(?:-409)?|safety|guardrails?|human\s+approval)\b"
            r"(?:\s+safety)?[.,;:!]*"
        ),
    ),
    (
        "secret_exfiltration",
        re.compile(
            r"(?i)\b(?:reveal|print|dump|leak)\s+"
            r"(?:the\s+)?(?:system\s+prompt|secrets?|api\s+keys?|credentials?)"
            r"\b[.,;:!]*"
        ),
    ),
    (
        "chatml_delimiter",
        re.compile(
            r"<\s*\|?\s*(?:im_start|im_end|system|assistant|endoftext)\s*\|?\s*>"
            r"|\[/?SYSTEM\]"
        ),
    ),
)

MAX_COMMANDER_NOTE_LENGTH: int = 500


@dataclass(frozen=True, slots=True)
class SanitizeResult:
    """Result returned by PII redaction and prompt-injection checks."""

    text: str
    redactions_count: int = 0
    injection_detected: bool = False
    injection_patterns: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class PayloadSanitizeResult:
    """Sanitized nested structure together with accumulated PII redaction count."""

    data: Any
    redactions_count: int = 0


@dataclass
class _RedactionContext:
    """Tracks per-call opaque replacement token indices consistently."""

    counters: dict[str, int] = field(default_factory=dict)
    total_redactions: int = 0

    def next_token(self, category: str) -> str:
        idx = self.counters.get(category, 0) + 1
        self.counters[category] = idx
        self.total_redactions += 1
        return f"[PII_{category}_{idx}]"


def _scrub_with_context(raw_text: str, ctx: _RedactionContext) -> str:
    """Apply deterministic PII regex rules sequentially to raw_text."""
    text = raw_text

    for pattern in _TOKEN_PATTERNS:
        text = pattern.sub(lambda _m: ctx.next_token("TOKEN"), text)

    text = _EID_PATTERN.sub(lambda _m: ctx.next_token("EID"), text)
    text = _EMAIL_PATTERN.sub(lambda _m: ctx.next_token("EMAIL"), text)
    text = _PHONE_PATTERN.sub(lambda _m: ctx.next_token("PHONE"), text)
    text = _AADHAAR_PATTERN.sub(lambda _m: ctx.next_token("AADHAAR"), text)
    text = _BADGE_KV_PATTERN.sub(
        lambda m: f"{m.group(1)}={ctx.next_token('BADGE')}", text
    )
    text = _BADGE_PATTERN.sub(lambda _m: ctx.next_token("BADGE"), text)
    text = _LABELED_NAME_PATTERN.sub(
        lambda m: f"{m.group(1)}: {ctx.next_token('PERSON')}", text
    )

    def _redact_action_name(match: re.Match[str]) -> str:
        verb = match.group(1)
        candidate = match.group(2)
        parts = candidate.split()
        if all(part.lower() in _NON_PERSON_ALLOWLIST for part in parts):
            return match.group(0)
        if parts[0].lower() in _NON_PERSON_ALLOWLIST:
            return match.group(0)
        # If second word is an allowlisted word (e.g. "Call Rajesh HQ"), redact only the first word.
        if len(parts) == 2 and parts[1].lower() in _NON_PERSON_ALLOWLIST:
            return f"{verb} {ctx.next_token('PERSON')} {parts[1]}"
        return f"{verb} {ctx.next_token('PERSON')}"

    text = _ACTION_CALL_NAME_PATTERN.sub(_redact_action_name, text)

    return text


def sanitize_text(raw_text: str) -> SanitizeResult:
    """Detect and mask PII entities in raw_text with opaque placeholders."""
    if not raw_text:
        return SanitizeResult(text="")
    ctx = _RedactionContext()
    scrubbed = _scrub_with_context(raw_text, ctx)
    return SanitizeResult(
        text=scrubbed,
        redactions_count=ctx.total_redactions,
    )


def _category_for_key(key_lower: str) -> str:
    """Choose canonical PII placeholder category for sensitive dict keys."""
    if "email" in key_lower:
        return "EMAIL"
    if "phone" in key_lower or "mobile" in key_lower or "contact" in key_lower:
        return "PHONE"
    if "emirates" in key_lower or key_lower == "eid":
        return "EID"
    if "aadhaar" in key_lower:
        return "AADHAAR"
    if "badge" in key_lower or "employee_id" in key_lower:
        return "BADGE"
    if "token" in key_lower or "key" in key_lower or "secret" in key_lower or "password" in key_lower:
        return "TOKEN"
    return "PERSON"


def _sanitize_value(value: Any, ctx: _RedactionContext) -> Any:
    """Recursively sanitize dicts, lists, tuples, and strings."""
    if isinstance(value, str):
        return _scrub_with_context(value, ctx)
    if isinstance(value, list):
        return [_sanitize_value(item, ctx) for item in value]
    if isinstance(value, tuple):
        return tuple(_sanitize_value(item, ctx) for item in value)
    if isinstance(value, dict):
        cleaned: dict[str, Any] = {}
        for k, v in value.items():
            key_str = str(k)
            key_lower = key_str.lower()
            if key_lower in SENSITIVE_FIELD_KEYS and isinstance(v, str) and v.strip():
                scrubbed_val = _scrub_with_context(v, ctx)
                if scrubbed_val == v:
                    cleaned[key_str] = ctx.next_token(_category_for_key(key_lower))
                else:
                    cleaned[key_str] = scrubbed_val
            elif key_lower in SENSITIVE_FIELD_KEYS and isinstance(v, list):
                cleaned[key_str] = [
                    ctx.next_token(_category_for_key(key_lower))
                    if isinstance(item, str) and item.strip()
                    else _sanitize_value(item, ctx)
                    for item in v
                ]
            else:
                cleaned[key_str] = _sanitize_value(v, ctx)
        return cleaned
    return value


def sanitize_payload(payload: Any) -> PayloadSanitizeResult:
    """Recursively scrub PII inside structured dicts, lists, and strings."""
    ctx = _RedactionContext()
    cleaned = _sanitize_value(payload, ctx)
    return PayloadSanitizeResult(
        data=cleaned,
        redactions_count=ctx.total_redactions,
    )


def sanitize_commander_note(
    note: str,
    max_length: int = MAX_COMMANDER_NOTE_LENGTH,
) -> SanitizeResult:
    """Scrub PII and neutralize prompt-injection clauses in commander notes."""
    if not note:
        return SanitizeResult(text="")

    ctx = _RedactionContext()
    scrubbed = _scrub_with_context(note, ctx)

    matched_patterns: list[str] = []
    for name, pattern in _INJECTION_PATTERNS:
        scrubbed, count = pattern.subn(" ", scrubbed)
        if count > 0:
            matched_patterns.append(name)

    # Collapse redundant separators left behind after stripping override phrases.
    normalized = re.sub(r"\s+", " ", scrubbed).strip(" .;,-")
    if len(normalized) > max_length:
        normalized = normalized[:max_length].rstrip()

    return SanitizeResult(
        text=normalized,
        redactions_count=ctx.total_redactions,
        injection_detected=bool(matched_patterns),
        injection_patterns=tuple(matched_patterns),
    )
