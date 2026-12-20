"""5-node LangGraph 1.x StateGraph engine with native HITL-409 checkpointing."""

from __future__ import annotations

from contextlib import AsyncExitStack
import json
import operator
import re
import time
from typing import Annotated, Any, Literal, TypedDict

from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.config import get_stream_writer
from langgraph.graph import END, START, StateGraph
from langgraph.types import interrupt
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from backend.app.agents.llm import (
    CommanderConstraints,
    TacticalPlanDecision,
    clean_and_dedupe_constraint_badges,
    did_last_llm_use_fallback,
    directive_explicitly_mentions_unit_unavailability,
    extract_explicit_requested_services,
    extract_unavailable_categories,
    invoke_structured_assessment,
    is_generic_resource_phrase,
    is_non_road_avoid_keyword,
    reconcile_decision_narrative,
)
from backend.app.config import Settings, get_settings
from backend.app.agents.tools import (
    build_operational_timeline,
    build_site_fleet_states,
    find_fleet_asset,
    get_site_telemetry_profile,
    has_available_ground_unit,
    is_asset_excluded,
    resolve_responder_for_route,
    run_compute_route,
    run_compute_route_lac_sectors,
    run_dispatch_corridor_clearance,
    run_invalidate_edges_near,
    run_query_available_fleet,
    run_query_exposed_personnel,
    run_update_fleet_manifest,
)
from backend.app.routing.solver import (
    BlockedPoint,
    ComputedRouteResult,
    DEDUP_DISTANCE_M,
    haversine_m,
)
from backend.app.schemas.protocol import (
    AgentThoughtEvent,
    CorridorClearanceDispatchedEvent,
    DispatchConfirmedEvent,
    FleetUpdatedEvent,
    GeoJsonLngLat,
    HitlDecisionEvent,
    HitlDecisionType,
    IncidentResolvedEvent,
    PrimaryVsAlternateDelta,
    ProtocolErrorEvent,
    RouteComputedEvent,
    TelemetryBreachEvent,
    TelemetrySeverity,
    ToolCallEvent,
)
from backend.app.security.guardrails import (
    evaluate_directive_guardrail,
    format_site_display_name,
    normalize_sanitized_directive,
)
from backend.app.security.sanitizer import (
    sanitize_commander_note,
    sanitize_payload,
    sanitize_text,
)

MAX_REPLAN_CYCLES: int = 5

IncidentStatus = Literal[
    "OPERATIONAL",
    "AWAITING_APPROVAL",
    "REPLANNING",
    "RESOLVED",
    "FAILED",
]


class HitlResumePayload(BaseModel):
    """Validated payload returned from LangGraph `interrupt()` upon resume."""

    model_config = ConfigDict(extra="ignore")

    decision: HitlDecisionType
    commander_note: str = Field(default="")
    raw_directive_redacted: str = Field(default="")
    extra_blocked_points: list[dict[str, Any]] = Field(default_factory=list)
    extra_citizen_report: dict[str, Any] | None = None
    extra_tool_traces: list[dict[str, Any]] = Field(default_factory=list)


class IncidentState(TypedDict):
    """Shared typed graph state checkpointed across nodes and HITL pauses."""

    incident_id: str
    site_id: str
    origin: GeoJsonLngLat
    destination: GeoJsonLngLat
    sensor_reading: dict[str, Any]
    blocked_points: list[dict[str, Any]]
    exposed_crew_count: int
    primary_route: dict[str, Any] | None
    alternate_route: dict[str, Any] | None
    alternate_route_edge_keys: list[list[int]]
    rejected_routes_edges: list[list[list[int]]]
    proposal: dict[str, Any] | None
    commander_note: str
    excluded_units: list[str]
    added_resources: list[dict[str, Any]]
    avoided_corridors: list[str]
    fleet_manifest: list[dict[str, Any]]
    operational_timeline: list[dict[str, Any]]
    citizen_reports: list[dict[str, Any]]
    corridor_clearance: dict[str, Any] | None
    selected_unit_id: str | None
    replan_count: int
    hitl_decision: HitlDecisionType | None
    status: IncidentStatus
    started_at: float
    replan_started_at: float
    replan_latency_s: float
    pii_redactions_count: Annotated[int, operator.add]
    tool_traces: Annotated[list[dict[str, Any]], operator.add]
    audit_id: str | None
    resolution: dict[str, Any] | None


_CHECKPOINTER: BaseCheckpointSaver[Any] | None = None
_CHECKPOINTER_STACK: AsyncExitStack | None = None


def configure_checkpointer_for_settings(
    app_settings: Settings | None = None,
) -> BaseCheckpointSaver[Any]:
    """Select InMemorySaver for offline SQLite or ensure active checkpointer."""
    global _CHECKPOINTER
    cfg = app_settings or get_settings()
    if not cfg.is_postgres:
        _CHECKPOINTER = InMemorySaver()
        return _CHECKPOINTER
    if _CHECKPOINTER is None:
        _CHECKPOINTER = InMemorySaver()
    return _CHECKPOINTER


async def open_checkpointer(
    app_settings: Settings | None = None,
) -> BaseCheckpointSaver[Any]:
    """Initialize AsyncPostgresSaver during FastAPI lifespan for Postgres URLs."""
    global _CHECKPOINTER, _CHECKPOINTER_STACK
    cfg = app_settings or get_settings()
    if not cfg.is_postgres:
        _CHECKPOINTER = InMemorySaver()
        return _CHECKPOINTER

    await close_checkpointer()
    stack = AsyncExitStack()
    try:
        pg_saver = await stack.enter_async_context(
            AsyncPostgresSaver.from_conn_string(cfg.postgres_conninfo)
        )
        await pg_saver.setup()
    except Exception:
        await stack.aclose()
        raise

    _CHECKPOINTER_STACK = stack
    _CHECKPOINTER = pg_saver
    return pg_saver


async def close_checkpointer() -> None:
    """Close any open AsyncPostgresSaver connection pool cleanly on shutdown."""
    global _CHECKPOINTER_STACK
    if _CHECKPOINTER_STACK is not None:
        await _CHECKPOINTER_STACK.aclose()
        _CHECKPOINTER_STACK = None


def get_checkpointer() -> BaseCheckpointSaver[Any]:
    """Return active checkpointer (AsyncPostgresSaver in Postgres, InMemorySaver offline)."""
    global _CHECKPOINTER
    if _CHECKPOINTER is None:
        return configure_checkpointer_for_settings()
    return _CHECKPOINTER


def reset_checkpointer() -> None:
    """Reset the active in-memory checkpointer between isolated test runs."""
    global _CHECKPOINTER, _CHECKPOINTER_STACK
    _CHECKPOINTER_STACK = None
    _CHECKPOINTER = InMemorySaver()


def _measured_seconds(since_counter: float) -> float:
    """Compute elapsed wall seconds preserving sub-millisecond non-zero precision."""
    elapsed = max(0.0, time.perf_counter() - since_counter)
    return max(round(elapsed, 4), 0.0001)


def _emit_stream_event(event: BaseModel) -> None:
    """Write a serialized protocol event to LangGraph custom stream if active."""
    try:
        writer = get_stream_writer()
    except RuntimeError:
        return
    writer(event.model_dump(mode="json"))


def _route_result_to_dict(route: ComputedRouteResult) -> dict[str, Any]:
    """Convert Module 1 ComputedRouteResult dataclass into JSON-safe dict."""
    return {
        "site_id": route.site_id,
        "route_id": route.route_id,
        "route_label": route.route_label,
        "coordinates": [list(pt) for pt in route.coordinates],
        "distance_km": route.distance_km,
        "eta_seconds": route.eta_seconds,
        "mode": route.mode,
        "blocked_edges_count": route.blocked_edges_count,
        "ground_reachable": route.ground_reachable,
        "contingency_type": route.contingency_type,
    }


def _classify_severity(
    reading_value: float,
    threshold_value: float,
    extreme_threshold: float,
) -> TelemetrySeverity:
    """Map numeric telemetry reading against configured severity bands."""
    if reading_value >= extreme_threshold:
        return "extreme"
    if reading_value >= threshold_value:
        return "critical"
    return "elevated"


def _normalize_blocked_points(
    raw_points: list[dict[str, Any]],
    merge_distance_m: float = DEDUP_DISTANCE_M,
) -> list[dict[str, float]]:
    """Coerce and spatially deduplicate hazard points within merge_distance_m."""
    normalized: list[dict[str, float]] = []
    for pt in raw_points:
        lng = round(float(pt["lng"]), 6)
        lat = round(float(pt["lat"]), 6)
        radius = float(pt.get("radius_m", 75.0))
        merged = False
        for existing in normalized:
            if haversine_m(existing["lng"], existing["lat"], lng, lat) <= merge_distance_m:
                if radius > existing["radius_m"]:
                    existing["radius_m"] = radius
                merged = True
                break
        if not merged:
            normalized.append({"lng": lng, "lat": lat, "radius_m": radius})
    return normalized


def _apply_commander_constraints_to_blocks(
    commander_note: str,
    prior_blocks: list[dict[str, Any]],
    prior_alternate: dict[str, Any] | None,
    replan_count: int,
    constraints: CommanderConstraints,
    has_penalized_routes: bool = False,
) -> list[dict[str, float]]:
    """Expand road exclusions from commander coordinates or radius widening."""
    blocks = _normalize_blocked_points(prior_blocks)

    coord_matches = re.findall(
        r"(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,2}\.\d+)",
        commander_note,
    )
    added_explicit = False
    for lng_str, lat_str in coord_matches:
        lng_val = float(lng_str)
        lat_val = float(lat_str)
        if -180.0 <= lng_val <= 180.0 and -90.0 <= lat_val <= 90.0:
            blocks.append({"lng": lng_val, "lat": lat_val, "radius_m": 150.0})
            added_explicit = True

    if constraints.widen_perimeter:
        blocks = [
            {
                "lng": pt["lng"],
                "lat": pt["lat"],
                "radius_m": min(2500.0, pt["radius_m"] + 75.0),
            }
            for pt in blocks
        ]

    # Fallback midpoint bubble only if prior edge keys were not captured.
    prior_mode = prior_alternate.get("mode") if prior_alternate else None
    if (
        not has_penalized_routes
        and constraints.allow_aerial
        and not constraints.force_aerial
        and not added_explicit
        and prior_alternate is not None
        and prior_mode == "ground"
    ):
        coords = prior_alternate.get("coordinates") or []
        if len(coords) >= 3:
            sample_idx = min(
                len(coords) - 2,
                max(1, (len(coords) // 2) + (replan_count - 1)),
            )
            mid_lng, mid_lat = coords[sample_idx]
            blocks.append(
                {
                    "lng": float(mid_lng),
                    "lat": float(mid_lat),
                    "radius_m": 110.0,
                }
            )

    return _normalize_blocked_points(blocks)


def build_initial_incident_state(
    incident_id: str,
    site_id: str,
    origin: GeoJsonLngLat,
    destination: GeoJsonLngLat,
    sensor_reading: dict[str, Any] | None = None,
    blocked_points: list[dict[str, Any]] | None = None,
    primary_route: ComputedRouteResult | dict[str, Any] | None = None,
    citizen_reports: list[dict[str, Any]] | None = None,
) -> IncidentState:
    """Create initial LangGraph IncidentState seeded cleanly for a site."""
    profile = get_site_telemetry_profile(site_id)
    sensor_payload = dict(sensor_reading or {})
    sensor_payload.setdefault("sensor_id", profile.sensor_id)
    sensor_payload.setdefault("metric_name", profile.metric_name)
    sensor_payload.setdefault("reading_value", profile.default_reading)
    sensor_payload.setdefault("unit", profile.unit)
    sensor_payload.setdefault("sector_id", profile.default_sector)

    serialized_primary = (
        _route_result_to_dict(primary_route)
        if isinstance(primary_route, ComputedRouteResult)
        else primary_route
    )

    now = time.perf_counter()
    return {
        "incident_id": incident_id,
        "site_id": site_id,
        "origin": origin,
        "destination": destination,
        "sensor_reading": sensor_payload,
        "blocked_points": list(blocked_points or []),
        "exposed_crew_count": profile.sector_crew[profile.default_sector],
        "primary_route": serialized_primary,
        "alternate_route": None,
        "alternate_route_edge_keys": [],
        "rejected_routes_edges": [],
        "proposal": None,
        "commander_note": "",
        "excluded_units": [],
        "added_resources": [],
        "avoided_corridors": [],
        "fleet_manifest": build_site_fleet_states(site_id),
        "operational_timeline": [],
        "citizen_reports": list(citizen_reports or []),
        "corridor_clearance": None,
        "selected_unit_id": None,
        "replan_count": 0,
        "hitl_decision": None,
        "status": "OPERATIONAL",
        "started_at": now,
        "replan_started_at": now,
        "replan_latency_s": 0.0001,
        "pii_redactions_count": 0,
        "tool_traces": [],
        "audit_id": None,
        "resolution": None,
    }


async def perception_node(state: IncidentState) -> dict[str, Any]:
    """Validate sensor telemetry breach against site thresholds."""
    site_id = state["site_id"]
    incident_id = state["incident_id"]
    profile = get_site_telemetry_profile(site_id)
    started_at = state.get("started_at") or time.perf_counter()

    sanitized_sensor = sanitize_payload(state["sensor_reading"])
    sensor = sanitized_sensor.data
    redactions = sanitized_sensor.redactions_count

    sensor_id = str(sensor.get("sensor_id", profile.sensor_id))
    metric_name = str(sensor.get("metric_name", profile.metric_name))
    reading_value = float(sensor.get("reading_value", profile.default_reading))
    unit = str(sensor.get("unit", profile.unit))
    sector_id = str(sensor.get("sector_id", profile.default_sector))
    severity = _classify_severity(
        reading_value,
        profile.threshold_value,
        profile.extreme_threshold,
    )
    exposed_count = profile.sector_crew.get(
        sector_id, profile.sector_crew[profile.default_sector]
    )

    clean_summary = sanitize_text(
        f"{format_site_display_name(site_id)} — Sensor {sensor_id} reported {severity} {metric_name} "
        f"breach ({reading_value}{unit} vs {profile.threshold_value}{unit} limit) "
        f"in Sector {sector_id}."
    )
    redactions += clean_summary.redactions_count

    breach_event = TelemetryBreachEvent(
        incident_id=incident_id,
        sensor_id=sensor_id,
        metric_name=metric_name,
        reading_value=reading_value,
        unit=unit,
        threshold_value=profile.threshold_value,
        severity=severity,
        sector_id=sector_id,
        exposed_workers_count=exposed_count,
    )
    _emit_stream_event(breach_event)

    _emit_stream_event(
        AgentThoughtEvent(
            incident_id=incident_id,
            agent_name="Perception",
            step="telemetry_validation",
            summary=clean_summary.text,
        )
    )

    return {
        "started_at": started_at,
        "sensor_reading": sensor,
        "exposed_crew_count": exposed_count,
        "pii_redactions_count": redactions,
    }


async def risk_analyst_node(state: IncidentState) -> dict[str, Any]:
    """Run deterministic personnel exposure lookup tool and quantify risk."""
    site_id = state["site_id"]
    incident_id = state["incident_id"]
    profile = get_site_telemetry_profile(site_id)
    sector_clean = sanitize_text(
        str(state["sensor_reading"].get("sector_id", profile.default_sector))
    )
    sector_id = sector_clean.text

    report, trace = run_query_exposed_personnel(
        site_id=site_id,
        hazard_zone=sector_id,
    )
    exposed_crew = int(report["exposed_crew_count"])

    _emit_stream_event(
        ToolCallEvent(
            incident_id=incident_id,
            agent_name="RiskAnalyst",
            tool_name=trace.tool_name,
            args_summary=trace.args_summary,
            result_summary=trace.result_summary,
            latency_ms=trace.latency_ms,
        )
    )

    reading_val = float(
        state["sensor_reading"].get("reading_value", profile.default_reading)
    )
    severity = _classify_severity(
        reading_val,
        profile.threshold_value,
        profile.extreme_threshold,
    )
    risk_summary = sanitize_text(
        f"{format_site_display_name(site_id)} — {severity.upper()} perimeter exposure: {exposed_crew} "
        f"anonymized personnel in Sector {sector_id} ({profile.authority})."
    )

    _emit_stream_event(
        AgentThoughtEvent(
            incident_id=incident_id,
            agent_name="RiskAnalyst",
            step="exposure_assessment",
            summary=risk_summary.text,
        )
    )

    return {
        "exposed_crew_count": exposed_crew,
        "pii_redactions_count": sector_clean.redactions_count
        + risk_summary.redactions_count,
        "tool_traces": [trace.to_dict()],
    }


async def route_navigator_node(state: IncidentState) -> dict[str, Any]:
    """Invalidate compromised road edges, compute bypass route, build HITL proposal."""
    nav_t0 = time.perf_counter()
    site_id = state["site_id"]
    incident_id = state["incident_id"]
    origin = state["origin"]
    destination = state["destination"]
    profile = get_site_telemetry_profile(site_id)
    new_traces: list[dict[str, Any]] = []

    primary_dict = state.get("primary_route")
    if primary_dict is None:
        primary_res, primary_trace = run_compute_route(
            site_id=site_id,
            origin=origin,
            destination=destination,
            blocked_points=[],
            allow_aerial_fallback=True,
        )
        new_traces.append(primary_trace.to_dict())
        _emit_stream_event(
            ToolCallEvent(
                incident_id=incident_id,
                agent_name="RouteNavigator",
                tool_name=primary_trace.tool_name,
                args_summary=primary_trace.args_summary,
                result_summary=primary_trace.result_summary,
                latency_ms=primary_trace.latency_ms,
            )
        )
        primary_dict = _route_result_to_dict(primary_res)

    effective_blocks = _normalize_blocked_points(state.get("blocked_points", []))
    raw_state_note = state.get("commander_note", "")
    safe_commander_note = sanitize_commander_note(raw_state_note)
    clean_note = safe_commander_note.text
    directive_guardrail = evaluate_directive_guardrail(raw_state_note, site_id)
    if directive_guardrail.allowed:
        directive_guardrail = evaluate_directive_guardrail(clean_note, site_id)
    rejected_route_batches: list[tuple[tuple[int, int, int], ...]] = [
        tuple((int(e[0]), int(e[1]), int(e[2])) for e in route_edges)
        for route_edges in (state.get("rejected_routes_edges") or [])
        if route_edges
    ]
    prior_excluded = list(state.get("excluded_units") or [])
    prior_added = [dict(item) for item in (state.get("added_resources") or [])]
    prior_avoided = [str(item) for item in (state.get("avoided_corridors") or [])]
    prior_proposal = state.get("proposal") or {}
    prior_alt = state.get("alternate_route")
    prior_unit_id = str(prior_proposal.get("responder_unit_id") or state.get("selected_unit_id") or "").strip()
    prior_unit_label = str(prior_proposal.get("responder_unit_label") or "").strip() or None
    if prior_unit_label is None and prior_alt is not None:
        prior_unit_id, prior_unit_label = resolve_responder_for_route(
            site_id,
            "aerial" if prior_alt.get("mode") == "aerial" else "ground",
            prior_alt.get("contingency_type", "none"),
            excluded_units=prior_excluded,
        )

    _emit_stream_event(
        AgentThoughtEvent(
            incident_id=incident_id,
            agent_name="RouteNavigator",
            step="tactical_reasoning_started",
            summary="Checking available rescue units and safer bypass roads...",
        )
    )

    available_fleet, fleet_trace = run_query_available_fleet(
        site_id=site_id,
        excluded_unit_ids=prior_excluded,
        added_resources=prior_added,
    )
    new_traces.append(fleet_trace.to_dict())
    _emit_stream_event(
        ToolCallEvent(
            incident_id=incident_id,
            agent_name="RouteNavigator",
            tool_name=fleet_trace.tool_name,
            args_summary=fleet_trace.args_summary,
            result_summary=fleet_trace.result_summary,
            latency_ms=fleet_trace.latency_ms,
        )
    )

    sensor = state.get("sensor_reading") or {}
    prior_mode = str(prior_alt.get("mode", "ground")) if prior_alt is not None else "ground"
    replan_count = int(state.get("replan_count", 0))
    citizen_reports = [dict(r) for r in (state.get("citizen_reports") or [])]
    impacted_reports = [r for r in citizen_reports if r.get("corridor_impacted")]
    citizen_context_parts = [
        f"[{r.get('channel_source', 'FIELD FEED')}] ({r.get('status_label', 'IMPACTED')}): "
        f"{r.get('sanitized_report', '')}"
        for r in impacted_reports[-3:]
    ]
    citizen_context = "; ".join(citizen_context_parts) if citizen_context_parts else "none"
    prior_route_note = ""
    if prior_alt is not None:
        prior_route_note = (
            f"Prior plan proposed {prior_unit_label or prior_unit_id} ({prior_unit_id}) via "
            f"{prior_alt.get('route_label', 'corridor')} (mode={prior_mode}, "
            f"contingency={prior_alt.get('contingency_type', 'none')}, "
            f"distance_km={prior_alt.get('distance_km', 0)}, eta_s={prior_alt.get('eta_seconds', 0)})."
        )

    fleet_summary_items = [
        f"{a['unit_id']}: {a['name']} [{a['mode_capability']}, cap {a['capacity']}]"
        for a in available_fleet
    ]

    if not directive_guardrail.allowed:
        safe_selected_id = prior_unit_id or (
            str(available_fleet[0]["unit_id"]) if available_fleet else profile.backup_unit_id
        )
        plan = TacticalPlanDecision(
            selected_unit_id=safe_selected_id,
            newly_excluded_unit_ids=[],
            added_resources=[],
            avoided_corridors=[],
            allow_aerial=True,
            force_aerial=False,
            allow_staging_contingency=False,
            avoid_keywords=[],
            force_alternate_corridor=False,
            applied_constraint_badges=[
                directive_guardrail.badge or "Guardrail: Directive Blocked"
            ],
            tactical_summary=directive_guardrail.summary,
            safety_rationale=directive_guardrail.rationale,
        )
    else:
        planner_prompt = "\n".join(
            [
                f"site={site_id}",
                f"authority={profile.authority}",
                (
                    f"sensor={sensor.get('sensor_id', profile.sensor_id)} "
                    f"reading={sensor.get('reading_value', profile.default_reading)}{profile.unit} "
                    f"(limit {profile.threshold_value}{profile.unit})"
                ),
                f"exposed_crew={state.get('exposed_crew_count', profile.sector_crew[profile.default_sector])}",
                f"blocked_points={json.dumps(effective_blocks)}",
                f"excluded_unit_ids={json.dumps(prior_excluded)}",
                f"prior_unit_id={prior_unit_id}",
                f"prior_unit_label={prior_unit_label or ''}",
                f"prior_route_mode={prior_mode}",
                f"prior_plan_summary={prior_route_note}",
                f"replan_count={replan_count}",
                f"rejected_corridors_count={len(rejected_route_batches)}",
                f"citizen_reports_context={citizen_context}",
                f"commander_note={clean_note}",
                f"available_fleet={'; '.join(fleet_summary_items)}",
            ]
        )

        plan = await invoke_structured_assessment(
            schema=TacticalPlanDecision,
            system_prompt=(
                "You are RiskEngine RouteNavigator, a tactical emergency planner. "
                "Pick a valid non-excluded selected_unit_id from available_fleet matching ground/staging/aerial mode. "
                "Add unavailable/blocked/stuck units into newly_excluded_unit_ids ONLY when commander_note explicitly says a unit or vehicle type is unavailable, busy, stuck, broken, grounded, or excluded. "
                "For pure map road-blockage clicks and hazard citizen reports, leave newly_excluded_unit_ids=[]. "
                "If commander_note explicitly names a NEW external resource or service type not already in available_fleet "
                "(e.g. 'fire engine', 'fire truck', 'fire extinguisher', 'rescue boat', 'mobile pump', 'recon drone', '2 extra DCD rescue vans'), "
                "add object items shaped like [{\"name\": \"...\", \"type\": \"...\"}] to added_resources and select it as selected_unit_id; "
                "for sequencing like 'deploy fire engines first and next ambulance', do NOT exclude the ambulance — dispatch the first requested unit and note the follow-up unit as staged secondary support; "
                "leave added_resources=[] for vague requests like 'deploy some other available resources' and switch among existing fleet instead. "
                "NEVER put 'fire', firefighting equipment terms, weather/hazard nouns ('storm', 'flood', 'tanker', 'debris', 'subsidence', 'blocked lanes'), or raw coordinates in avoid_keywords/avoided_corridors. "
                "Keep allow_aerial=true and allow_staging_contingency=false by default; only set allow_aerial=false and "
                "allow_staging_contingency=true if aviation/helicopters are explicitly forbidden or an aerial route was rejected. "
                "Honor citizen_reports_context, road avoid_keywords/avoided_corridors, and force_alternate_corridor when replanning. "
                "Return 2-4 concise applied_constraint_badges, a clear tactical_summary, and a safety_rationale."
            ),
            user_prompt=planner_prompt,
        )

        if did_last_llm_use_fallback():
            _emit_stream_event(
                AgentThoughtEvent(
                    incident_id=incident_id,
                    agent_name="RouteNavigator",
                    step="tactical_planner_fallback_warning",
                    summary=(
                        "Warning: Live LLM transport unavailable or timed out; using emergency deterministic tactical parser."
                    ),
                )
            )

    # Accumulate exclusions while resolving unit names to canonical manifest unit_ids
    merged_added: list[dict[str, Any]] = []
    seen_added_names: set[str] = set()
    explicit_requested = (
        [
            spec.model_dump()
            for spec in extract_explicit_requested_services(clean_note, site_id=site_id)
        ]
        if directive_guardrail.allowed
        else []
    )
    for raw_add in [*prior_added, *[r.model_dump() for r in plan.added_resources], *explicit_requested]:
        add_name = " ".join(str(raw_add.get("name", "")).split()).strip()
        if not add_name or is_generic_resource_phrase(add_name):
            continue
        add_key = add_name.lower()
        if add_key in seen_added_names:
            continue
        seen_added_names.add(add_key)
        merged_added.append(dict(raw_add))

    allow_new_exclusions = (
        directive_guardrail.allowed
        and directive_explicitly_mentions_unit_unavailability(clean_note)
    )
    if allow_new_exclusions:
        category_exclusions: list[str] = []
        unavailable_cats = extract_unavailable_categories(clean_note)
        if unavailable_cats:
            for asset in available_fleet:
                if (
                    asset.get("category") in unavailable_cats
                    or ("medical" in unavailable_cats and "ambulance" in str(asset.get("name", "")).lower())
                ):
                    category_exclusions.append(str(asset["unit_id"]))
    else:
        category_exclusions = []

    new_excl_candidates = (
        [*plan.newly_excluded_unit_ids, *category_exclusions]
        if allow_new_exclusions
        else []
    )
    merged_excluded: list[str] = []
    seen_excluded_norm: set[str] = set()
    for raw_excl in [*prior_excluded, *new_excl_candidates]:
        matched_asset = find_fleet_asset(site_id, str(raw_excl), added_resources=merged_added)
        canonical = matched_asset["unit_id"] if matched_asset else " ".join(str(raw_excl).split()).strip()
        norm_key = re.sub(r"[^a-z0-9]+", " ", canonical.lower()).strip()
        if canonical and norm_key and norm_key not in seen_excluded_norm:
            seen_excluded_norm.add(norm_key)
            merged_excluded.append(canonical)

    merged_avoided: list[str] = []
    seen_avoided: set[str] = set()
    for raw_cor in [*prior_avoided, *plan.avoid_keywords, *plan.avoided_corridors]:
        cor_clean = " ".join(str(raw_cor).split()).strip()
        if is_non_road_avoid_keyword(cor_clean, clean_note):
            continue
        cor_key = cor_clean.lower()
        if cor_clean and cor_key not in seen_avoided:
            seen_avoided.add(cor_key)
            merged_avoided.append(cor_clean)

    excluded_display_names: list[str] = [
        (find_fleet_asset(site_id, uid, added_resources=merged_added) or {}).get("name", uid)
        for uid in merged_excluded
    ]

    block_constraints = CommanderConstraints(
        allow_aerial=plan.allow_aerial,
        force_aerial=plan.force_aerial,
        avoid_keywords=list(merged_avoided),
        contingency_preference=(
            "staging_extraction"
            if plan.allow_staging_contingency or not plan.allow_aerial
            else "default"
        ),
        widen_perimeter=any(
            "widen" in b.lower() or "expand" in b.lower()
            for b in plan.applied_constraint_badges
        ),
        excluded_units=merged_excluded,
        switch_resource=bool(plan.newly_excluded_unit_ids or merged_excluded),
    )
    if state.get("status") == "REPLANNING" and directive_guardrail.allowed:
        effective_blocks = _apply_commander_constraints_to_blocks(
            commander_note=clean_note,
            prior_blocks=effective_blocks,
            prior_alternate=prior_alt,
            replan_count=replan_count,
            constraints=block_constraints,
            has_penalized_routes=bool(rejected_route_batches),
        )

    blocked_objs: list[BlockedPoint] = []
    total_invalidated = 0
    for pt in effective_blocks:
        inv_res, inv_trace = run_invalidate_edges_near(
            site_id=site_id,
            lng=pt["lng"],
            lat=pt["lat"],
            radius_m=pt["radius_m"],
        )
        total_invalidated += inv_res.invalidated_edges_count
        blocked_objs.append(
            BlockedPoint(
                lng=pt["lng"],
                lat=pt["lat"],
                radius_m=pt["radius_m"],
            )
        )
        new_traces.append(inv_trace.to_dict())
        _emit_stream_event(
            ToolCallEvent(
                incident_id=incident_id,
                agent_name="RouteNavigator",
                tool_name=inv_trace.tool_name,
                args_summary=inv_trace.args_summary,
                result_summary=inv_trace.result_summary,
                latency_ms=inv_trace.latency_ms,
            )
        )

    if plan.force_aerial and plan.allow_aerial:
        # Disconnect corridor endpoints so solver returns canonical 180 km/h air vector.
        blocked_objs.extend(
            [
                BlockedPoint(lng=origin[0], lat=origin[1], radius_m=1500.0),
                BlockedPoint(
                    lng=destination[0], lat=destination[1], radius_m=1500.0
                ),
            ]
        )

    ground_units_available = has_available_ground_unit(site_id, merged_excluded)
    penalize = (
        rejected_route_batches
        if (
            directive_guardrail.allowed
            and (rejected_route_batches or plan.force_alternate_corridor)
        )
        else None
    )
    if not directive_guardrail.allowed and prior_alt is not None:
        alt_res = ComputedRouteResult(
            site_id=site_id,
            route_id=str(prior_alt.get("route_id", "SAFE-PRESERVED")),
            route_label=str(prior_alt.get("route_label", "Preserved Safe Corridor")),
            coordinates=[
                (float(pt[0]), float(pt[1]))
                for pt in (prior_alt.get("coordinates") or [])
            ],
            distance_km=float(prior_alt.get("distance_km", 0.0)),
            eta_seconds=float(prior_alt.get("eta_seconds", 0.0)),
            mode="aerial" if prior_alt.get("mode") == "aerial" else "ground",
            blocked_edges_count=int(prior_alt.get("blocked_edges_count", 0)),
            ground_reachable=bool(prior_alt.get("ground_reachable", True)),
            edge_keys=[
                (int(e[0]), int(e[1]), int(e[2]))
                for e in (state.get("alternate_route_edge_keys") or [])
            ],
            contingency_type=str(prior_alt.get("contingency_type", "none")),  # type: ignore[arg-type]
        )
    else:
        alt_res, alt_trace = run_compute_route(
            site_id=site_id,
            origin=origin,
            destination=destination,
            blocked_points=blocked_objs,
            allow_aerial_fallback=plan.allow_aerial,
            avoid_keywords=merged_avoided,
            allow_staging_contingency=(
                plan.allow_staging_contingency
                or not plan.allow_aerial
                or not ground_units_available
            ),
            penalized_edges=penalize,
        )
        new_traces.append(alt_trace.to_dict())
        _emit_stream_event(
            ToolCallEvent(
                incident_id=incident_id,
                agent_name="RouteNavigator",
                tool_name=alt_trace.tool_name,
                args_summary=alt_trace.args_summary,
                result_summary=alt_trace.result_summary,
                latency_ms=alt_trace.latency_ms,
            )
        )

    if plan.force_aerial and plan.allow_aerial and alt_res.mode == "aerial":
        # Report true hazard-blocked edges instead of the two 1500m endpoint-disconnect circles.
        alt_res = ComputedRouteResult(
            site_id=alt_res.site_id,
            route_id=alt_res.route_id,
            route_label=alt_res.route_label,
            coordinates=alt_res.coordinates,
            distance_km=alt_res.distance_km,
            eta_seconds=alt_res.eta_seconds,
            mode=alt_res.mode,
            blocked_edges_count=total_invalidated,
            ground_reachable=alt_res.ground_reachable,
            edge_keys=alt_res.edge_keys,
            contingency_type=alt_res.contingency_type,
        )

    # Reconcile LLM's selected unit against physical route mode & non-excluded fleet manifest
    chosen_asset = find_fleet_asset(site_id, plan.selected_unit_id, added_resources=merged_added)
    chosen_valid = (
        chosen_asset is not None
        and not is_asset_excluded(chosen_asset, merged_excluded)
    )
    chosen_cap = chosen_asset["mode_capability"] if chosen_asset else ""
    if alt_res.mode == "aerial":
        needs_reconcile = not chosen_valid or chosen_cap != "aerial"
    elif alt_res.contingency_type == "staging_extraction":
        needs_reconcile = not chosen_valid or chosen_cap != "staging"
    else:
        needs_reconcile = not chosen_valid or chosen_cap == "aerial"

    if needs_reconcile:
        unit_id, unit_label = resolve_responder_for_route(
            site_id,
            alt_res.mode,
            alt_res.contingency_type,
            excluded_units=merged_excluded,
        )
        chosen_asset = find_fleet_asset(site_id, unit_id, added_resources=merged_added)
    else:
        assert chosen_asset is not None
        unit_id = str(chosen_asset["unit_id"])
        unit_label = str(chosen_asset["name"])

    reconciled_summary = plan.tactical_summary
    reconciled_rationale = plan.safety_rationale
    reconciled_badges = [str(b).strip() for b in plan.applied_constraint_badges if str(b).strip()]
    if directive_guardrail.allowed:
        reconciled_badges, reconciled_summary, reconciled_rationale = (
            reconcile_decision_narrative(
                unit_id=unit_id,
                unit_label=unit_label,
                mode_capability=str((chosen_asset or {}).get("mode_capability", alt_res.mode)),
                equipment=list((chosen_asset or {}).get("equipment") or []),
                capacity=int((chosen_asset or {}).get("capacity", 6)),
                badges=reconciled_badges,
                tactical_summary=reconciled_summary,
                safety_rationale=reconciled_rationale,
                site_id=site_id,
                added_resources=merged_added,
                excluded_unit_ids=merged_excluded,
                commander_note=clean_note,
                force_rewrite=needs_reconcile,
            )
        )

    _emit_stream_event(
        AgentThoughtEvent(
            incident_id=incident_id,
            agent_name="RouteNavigator",
            step=(
                "guardrail_blocked"
                if not directive_guardrail.allowed
                else (
                    f"replan_cycle_{replan_count}"
                    if replan_count > 0
                    else "dynamic_route_solve"
                )
            ),
            summary=reconciled_summary,
        )
    )

    fleet_states, fleet_mut_trace = run_update_fleet_manifest(
        site_id=site_id,
        excluded_unit_ids=merged_excluded,
        added_resources=merged_added,
        selected_unit_id=unit_id,
        is_dispatched=False,
    )
    new_traces.append(fleet_mut_trace.to_dict())
    _emit_stream_event(
        ToolCallEvent(
            incident_id=incident_id,
            agent_name="RouteNavigator",
            tool_name=fleet_mut_trace.tool_name,
            args_summary=fleet_mut_trace.args_summary,
            result_summary=fleet_mut_trace.result_summary,
            latency_ms=fleet_mut_trace.latency_ms,
        )
    )

    all_traces = [*(state.get("tool_traces") or []), *new_traces]
    timeline_rows = build_operational_timeline(
        site_id=site_id,
        sensor_id=str(sensor.get("sensor_id", profile.sensor_id)),
        reading_value=float(sensor.get("reading_value", profile.default_reading)),
        threshold_value=profile.threshold_value,
        unit=str(sensor.get("unit", profile.unit)),
        exposed_crew_count=int(
            state.get("exposed_crew_count", profile.sector_crew[profile.default_sector])
        ),
        route_label=alt_res.route_label,
        distance_km=alt_res.distance_km,
        route_eta_seconds=alt_res.eta_seconds,
        route_mode=alt_res.mode,
        unit_label=unit_label,
        unit_capacity=int((chosen_asset or {}).get("capacity", 6)),
        replan_count=replan_count,
        status="AWAITING_APPROVAL",
        tool_traces=all_traces,
        citizen_reports=citizen_reports,
        corridor_clearance=state.get("corridor_clearance"),
    )

    _emit_stream_event(
        RouteComputedEvent(
            incident_id=incident_id,
            route_id=alt_res.route_id,
            route_label=alt_res.route_label,
            coordinates=alt_res.coordinates,
            distance_km=alt_res.distance_km,
            eta_seconds=alt_res.eta_seconds,
            mode=alt_res.mode,
            blocked_edges_count=alt_res.blocked_edges_count,
            contingency_type=alt_res.contingency_type,
            operational_timeline=timeline_rows,  # type: ignore[arg-type]
        )
    )

    _emit_stream_event(
        FleetUpdatedEvent(
            incident_id=incident_id,
            fleet_manifest=fleet_states,  # type: ignore[arg-type]
            excluded_unit_ids=merged_excluded,
            added_resources=merged_added,  # type: ignore[arg-type]
            avoided_corridors=merged_avoided,
            operational_timeline=timeline_rows,  # type: ignore[arg-type]
        )
    )

    primary_dist = float(primary_dict["distance_km"])
    primary_eta = float(primary_dict["eta_seconds"])
    primary_status = (
        "SEVERED"
        if (alt_res.blocked_edges_count > 0 or not alt_res.ground_reachable)
        else "CONGESTED"
    )
    delta = PrimaryVsAlternateDelta(
        primary_status=primary_status,
        alternate_route_label=alt_res.route_label,
        distance_delta_km=round(alt_res.distance_km - primary_dist, 3),
        eta_delta_seconds=round(alt_res.eta_seconds - primary_eta, 2),
        safety_notes=reconciled_rationale,
        contingency_type=alt_res.contingency_type,
        responder_unit_label=unit_label,
    )

    mode_descriptor = (
        "non-aerial staging extraction"
        if alt_res.contingency_type == "staging_extraction"
        else alt_res.mode
    )
    verified_stats = (
        f"[{alt_res.route_label}: {mode_descriptor}, {alt_res.distance_km:.2f} km, "
        f"ETA {alt_res.eta_seconds:.1f}s; {alt_res.blocked_edges_count} edge(s) avoided]"
    )
    proposal_summary = (
        f"Protocol HITL-409: {unit_label} ({unit_id}) — {reconciled_summary} {verified_stats}"
    )

    if not directive_guardrail.allowed:
        constraint_badges = [directive_guardrail.badge or "Guardrail: Directive Blocked"]
        effective_constraints_payload = {
            "allow_aerial": alt_res.mode == "aerial",
            "force_aerial": False,
            "avoid_keywords": [],
            "contingency_preference": (
                "staging_extraction"
                if alt_res.contingency_type == "staging_extraction"
                else ("aerial_extraction" if alt_res.mode == "aerial" else "ground_detour")
            ),
            "widen_perimeter": False,
            "excluded_units": excluded_display_names,
            "excluded_unit_ids": merged_excluded,
            "switch_resource": False,
            "applied_constraint_badges": constraint_badges,
        }
        replan_latency_s = float(state.get("replan_latency_s") or 0.0)
    else:
        constraint_badges = clean_and_dedupe_constraint_badges(
            reconciled_badges,
            avoid_keywords=merged_avoided,
        )
        effective_constraints_payload = {
            "allow_aerial": plan.allow_aerial,
            "force_aerial": plan.force_aerial,
            "avoid_keywords": list(merged_avoided),
            "contingency_preference": (
                "staging_extraction"
                if alt_res.contingency_type == "staging_extraction"
                else (
                    "aerial_extraction"
                    if alt_res.mode == "aerial"
                    else "ground_detour"
                )
            ),
            "widen_perimeter": block_constraints.widen_perimeter,
            "excluded_units": excluded_display_names,
            "excluded_unit_ids": merged_excluded,
            "switch_resource": bool(merged_excluded),
            "applied_constraint_badges": constraint_badges,
        }
        replan_ref = (
            state["replan_started_at"]
            if state.get("status") == "REPLANNING" and state.get("replan_started_at", 0.0) > 0.0
            else nav_t0
        )
        replan_latency_s = _measured_seconds(replan_ref)

    raw_directive_redacted = sanitize_text(raw_state_note).text.strip()
    proposal_payload = {
        "protocol_code": "HITL-409",
        "incident_id": incident_id,
        "site_id": site_id,
        "replan_count": replan_count,
        "contingency_type": alt_res.contingency_type,
        "selected_unit_id": unit_id,
        "selected_unit_name": unit_label,
        "responder_unit_id": unit_id,
        "responder_unit_label": unit_label,
        "tactical_summary": reconciled_summary,
        "safety_rationale": reconciled_rationale,
        "applied_constraint_badges": constraint_badges,
        "applied_constraints": effective_constraints_payload,
        "proposal_summary": proposal_summary,
        "primary_vs_alternate_delta": delta.model_dump(mode="json"),
        "invalidated_edges_checked": total_invalidated,
        "guardrail_status": directive_guardrail.reason_code,
        "raw_directive_redacted": raw_directive_redacted,
    }

    return {
        "blocked_points": effective_blocks,
        "primary_route": primary_dict,
        "alternate_route": _route_result_to_dict(alt_res),
        "alternate_route_edge_keys": [list(edge) for edge in alt_res.edge_keys],
        "excluded_units": merged_excluded,
        "added_resources": merged_added,
        "avoided_corridors": merged_avoided,
        "fleet_manifest": fleet_states,
        "operational_timeline": timeline_rows,
        "selected_unit_id": unit_id,
        "proposal": proposal_payload,
        "commander_note": (
            raw_directive_redacted if not directive_guardrail.allowed else clean_note
        ),
        "status": "AWAITING_APPROVAL",
        "replan_latency_s": replan_latency_s,
        "pii_redactions_count": 0,
        "tool_traces": new_traces,
    }


async def hitl_gate_node(state: IncidentState) -> dict[str, Any]:
    """Suspend execution cleanly via LangGraph native interrupt(proposal).

    Guardrail 1: Zero side effects run prior to `interrupt(...)` so resuming
    from the checkpoint never triggers duplicate broadcasts.
    """
    proposal = state.get("proposal") or {"protocol_code": "HITL-409"}
    resume_raw = interrupt(proposal)

    incident_id = state["incident_id"]
    try:
        parsed = HitlResumePayload.model_validate(resume_raw)
    except ValidationError as exc:
        _emit_stream_event(
            ProtocolErrorEvent(
                incident_id=incident_id,
                code="INVALID_HITL_DECISION",
                message="Invalid HITL decision payload supplied on resume.",
                recoverable=True,
                details=str(exc),
            )
        )
        return {
            "hitl_decision": "reject_replan",
            "commander_note": "Invalid HITL resume payload rejected.",
            "status": "FAILED",
        }

    raw_note = parsed.commander_note.strip() or (
        "Commander authorized emergency override."
        if parsed.decision == "approve"
        else "Commander requested alternate corridor replanning."
    )
    sanitized_note = sanitize_commander_note(raw_note)
    raw_redacted_note = sanitize_text(parsed.raw_directive_redacted or raw_note).text.strip()
    note = normalize_sanitized_directive(
        sanitized_note.text,
        sanitized_note.injection_detected,
        "Commander directive logged.",
    )
    note_redactions = sanitized_note.redactions_count

    merged_blocks = _normalize_blocked_points(
        [*state.get("blocked_points", []), *parsed.extra_blocked_points]
    )
    updated_reports = [dict(r) for r in (state.get("citizen_reports") or [])]
    if parsed.extra_citizen_report is not None:
        rep_id = str(parsed.extra_citizen_report.get("report_id", ""))
        if not rep_id or not any(str(r.get("report_id", "")) == rep_id for r in updated_reports):
            updated_reports.append(dict(parsed.extra_citizen_report))

    if parsed.decision == "approve":
        _emit_stream_event(
            HitlDecisionEvent(
                incident_id=incident_id,
                decision=parsed.decision,
                commander_note=note,
            )
        )
        _emit_stream_event(
            AgentThoughtEvent(
                incident_id=incident_id,
                agent_name="FleetDispatcher",
                step="hitl_409_authorized",
                summary=f"Commander approved the alternate rescue route: {note}",
            )
        )
        return {
            "hitl_decision": "approve",
            "commander_note": note,
            "pii_redactions_count": note_redactions,
        }

    # Layer 1 check BEFORE checking/incrementing replan_count so adversarial or off-topic
    # directives never burn MAX_REPLAN_CYCLES or overwrite the last real replan latency.
    pre_guardrail = evaluate_directive_guardrail(raw_note, state["site_id"])
    if pre_guardrail.allowed:
        pre_guardrail = evaluate_directive_guardrail(note, state["site_id"])

    prior_replans = state.get("replan_count", 0)
    if not pre_guardrail.allowed:
        display_blocked_note = raw_redacted_note or note
        _emit_stream_event(
            HitlDecisionEvent(
                incident_id=incident_id,
                decision=parsed.decision,
                commander_note=display_blocked_note,
            )
        )
        _emit_stream_event(
            AgentThoughtEvent(
                incident_id=incident_id,
                agent_name="RouteNavigator",
                step="guardrail_blocked",
                summary=f"{pre_guardrail.badge or 'Request blocked'}: {pre_guardrail.summary}",
            )
        )
        return {
            "hitl_decision": "reject_replan",
            "commander_note": display_blocked_note,
            "blocked_points": merged_blocks,
            "citizen_reports": updated_reports,
            "replan_count": prior_replans,
            "replan_started_at": 0.0,
            "pii_redactions_count": note_redactions,
            "tool_traces": list(parsed.extra_tool_traces),
            "status": "REPLANNING",
        }

    _emit_stream_event(
        HitlDecisionEvent(
            incident_id=incident_id,
            decision=parsed.decision,
            commander_note=note,
        )
    )

    next_replans = prior_replans + 1
    if prior_replans >= MAX_REPLAN_CYCLES:
        _emit_stream_event(
            ProtocolErrorEvent(
                incident_id=incident_id,
                code="MAX_REPLAN_LIMIT",
                message=(
                    f"Maximum replanning limit ({MAX_REPLAN_CYCLES}) reached; "
                    "manual intervention required."
                ),
                recoverable=True,
                details=f"Commander note: {note}",
            )
        )
        return {
            "hitl_decision": "reject_replan",
            "commander_note": note,
            "replan_count": next_replans,
            "pii_redactions_count": note_redactions,
            "status": "FAILED",
        }

    prior_edges = state.get("alternate_route_edge_keys") or []
    updated_rejected_routes = list(state.get("rejected_routes_edges") or [])
    if prior_edges:
        updated_rejected_routes.append([list(edge) for edge in prior_edges])

    _emit_stream_event(
        AgentThoughtEvent(
            incident_id=incident_id,
            agent_name="RouteNavigator",
            step="replan_requested",
            summary=(
                f"Replan requested (cycle {next_replans}/{MAX_REPLAN_CYCLES}): "
                f"{note}"
            ),
        )
    )
    return {
        "hitl_decision": "reject_replan",
        "commander_note": note,
        "blocked_points": merged_blocks,
        "citizen_reports": updated_reports,
        "rejected_routes_edges": updated_rejected_routes,
        "replan_count": next_replans,
        "replan_started_at": time.perf_counter(),
        "pii_redactions_count": note_redactions,
        "tool_traces": list(parsed.extra_tool_traces),
        "status": "REPLANNING",
    }


async def corridor_clearance_node(state: IncidentState) -> dict[str, Any]:
    """Automatically compute Telecom LAC sectors & propagate corridor clearance post-HITL."""
    if state.get("hitl_decision") != "approve":
        raise PermissionError(
            "CorridorClearance blocked: Protocol HITL-409 approval is required."
        )

    incident_id = state["incident_id"]
    site_id = state["site_id"]
    profile = get_site_telemetry_profile(site_id)
    route = state.get("alternate_route") or state.get("primary_route") or {}
    route_id = str(route.get("route_id", f"route-{site_id}"))
    route_label = str(route.get("route_label", "APPROVED BYPASS"))
    route_mode = str(route.get("mode", "ground"))
    contingency_type = str(route.get("contingency_type", "none"))
    raw_coords = [
        (float(pt[0]), float(pt[1]))
        for pt in (route.get("coordinates") or [state["origin"], state["destination"]])
    ]

    excluded_units = state.get("excluded_units") or []
    added_resources = [dict(x) for x in (state.get("added_resources") or [])]
    selected_uid = str(
        state.get("selected_unit_id")
        or (state.get("proposal") or {}).get("selected_unit_id")
        or ""
    ).strip()
    chosen_asset = (
        find_fleet_asset(site_id, selected_uid, added_resources=added_resources)
        if selected_uid
        else None
    )
    if chosen_asset is not None and not is_asset_excluded(chosen_asset, excluded_units):
        unit_label = str(chosen_asset["name"])
    else:
        _, unit_label = resolve_responder_for_route(
            site_id,
            "aerial" if route_mode == "aerial" else "ground",
            contingency_type  # type: ignore[arg-type]
            if contingency_type in ("none", "aerial_fallback", "staging_extraction")
            else "none",
            excluded_units=excluded_units,
        )
        chosen_asset = find_fleet_asset(
            site_id,
            selected_uid or profile.backup_unit_id,
            added_resources=added_resources,
        )

    lac_sectors, lac_trace = run_compute_route_lac_sectors(
        site_id=site_id,
        route_coords=raw_coords,
    )
    _emit_stream_event(
        ToolCallEvent(
            incident_id=incident_id,
            agent_name="CorridorClearance",
            tool_name=lac_trace.tool_name,
            args_summary=lac_trace.args_summary,
            result_summary=lac_trace.result_summary,
            latency_ms=lac_trace.latency_ms,
        )
    )

    clearance_record, dispatch_trace = run_dispatch_corridor_clearance(
        site_id=site_id,
        responder_unit=unit_label,
        route_id=route_id,
        lac_sectors=lac_sectors,
        route_distance_km=float(route.get("distance_km", 0.0) or 0.0),
    )
    _emit_stream_event(
        ToolCallEvent(
            incident_id=incident_id,
            agent_name="CorridorClearance",
            tool_name=dispatch_trace.tool_name,
            args_summary=dispatch_trace.args_summary,
            result_summary=dispatch_trace.result_summary,
            latency_ms=dispatch_trace.latency_ms,
        )
    )

    _emit_stream_event(
        AgentThoughtEvent(
            incident_id=incident_id,
            agent_name="CorridorClearance",
            step="corridor_clearance_propagated",
            summary=str(clearance_record["summary"]),
        )
    )

    clearance_traces = [lac_trace.to_dict(), dispatch_trace.to_dict()]
    all_traces = [*(state.get("tool_traces") or []), *clearance_traces]
    sensor = state.get("sensor_reading") or {}
    updated_timeline = build_operational_timeline(
        site_id=site_id,
        sensor_id=str(sensor.get("sensor_id", profile.sensor_id)),
        reading_value=float(sensor.get("reading_value", profile.default_reading)),
        threshold_value=profile.threshold_value,
        unit=str(sensor.get("unit", profile.unit)),
        exposed_crew_count=int(
            state.get("exposed_crew_count", profile.sector_crew[profile.default_sector])
        ),
        route_label=route_label,
        distance_km=float(route.get("distance_km", 0.0)),
        route_eta_seconds=float(route.get("eta_seconds", 0.0)),
        route_mode="aerial" if route_mode == "aerial" else "ground",
        unit_label=unit_label,
        unit_capacity=int((chosen_asset or {}).get("capacity", 6)),
        replan_count=int(state.get("replan_count", 0)),
        status="RESOLVED",
        tool_traces=all_traces,
        citizen_reports=state.get("citizen_reports", []),
        corridor_clearance=clearance_record,
    )

    _emit_stream_event(
        CorridorClearanceDispatchedEvent(
            incident_id=incident_id,
            clearance=clearance_record,  # type: ignore[arg-type]
            operational_timeline=updated_timeline,  # type: ignore[arg-type]
        )
    )

    return {
        "corridor_clearance": clearance_record,
        "operational_timeline": updated_timeline,
        "tool_traces": clearance_traces,
    }


def _route_after_hitl(state: IncidentState) -> str:
    """Route post-interrupt decision cleanly without duplicate dispatches."""
    if state.get("status") == "FAILED":
        return "max_replans_exceeded"
    if state.get("hitl_decision") == "approve":
        return "approve"
    return "replan"


async def dispatcher_and_audit_node(state: IncidentState) -> dict[str, Any]:
    """Execute dispatch & regulatory audit strictly downstream of HITL approval."""
    if state.get("hitl_decision") != "approve":
        raise PermissionError(
            "Dispatch blocked: Protocol HITL-409 approval is required."
        )

    incident_id = state["incident_id"]
    site_id = state["site_id"]
    profile = get_site_telemetry_profile(site_id)
    route = state.get("alternate_route") or state.get("primary_route") or {}
    route_id = str(route.get("route_id", f"route-{site_id}"))
    route_label = str(route.get("route_label", "APPROVED BYPASS"))
    route_mode = str(route.get("mode", "ground"))
    contingency_type = str(route.get("contingency_type", "none"))
    excluded_units = state.get("excluded_units") or []
    added_resources = [dict(x) for x in (state.get("added_resources") or [])]
    avoided_corridors = [str(x) for x in (state.get("avoided_corridors") or [])]
    selected_uid = str(
        state.get("selected_unit_id")
        or (state.get("proposal") or {}).get("selected_unit_id")
        or ""
    ).strip()
    chosen_asset = (
        find_fleet_asset(site_id, selected_uid, added_resources=added_resources)
        if selected_uid
        else None
    )
    if chosen_asset is not None and not is_asset_excluded(chosen_asset, excluded_units):
        unit_id = str(chosen_asset["unit_id"])
        unit_label = str(chosen_asset["name"])
    else:
        unit_id, unit_label = resolve_responder_for_route(
            site_id,
            "aerial" if route_mode == "aerial" else "ground",
            contingency_type  # type: ignore[arg-type]
            if contingency_type in ("none", "aerial_fallback", "staging_extraction")
            else "none",
            excluded_units=excluded_units,
        )
        chosen_asset = find_fleet_asset(site_id, unit_id, added_resources=added_resources)

    final_fleet = build_site_fleet_states(
        site_id,
        excluded_unit_ids=excluded_units,
        added_resources=added_resources,
        selected_unit_id=unit_id,
        is_dispatched=True,
    )
    sensor = state.get("sensor_reading") or {}
    final_timeline = build_operational_timeline(
        site_id=site_id,
        sensor_id=str(sensor.get("sensor_id", profile.sensor_id)),
        reading_value=float(sensor.get("reading_value", profile.default_reading)),
        threshold_value=profile.threshold_value,
        unit=str(sensor.get("unit", profile.unit)),
        exposed_crew_count=int(
            state.get("exposed_crew_count", profile.sector_crew[profile.default_sector])
        ),
        route_label=route_label,
        distance_km=float(route.get("distance_km", 0.0)),
        route_eta_seconds=float(route.get("eta_seconds", 0.0)),
        route_mode="aerial" if route_mode == "aerial" else "ground",
        unit_label=unit_label,
        unit_capacity=int((chosen_asset or {}).get("capacity", 6)),
        replan_count=int(state.get("replan_count", 0)),
        status="RESOLVED",
        tool_traces=state.get("tool_traces", []),
        citizen_reports=state.get("citizen_reports", []),
        corridor_clearance=state.get("corridor_clearance"),
    )

    _emit_stream_event(
        FleetUpdatedEvent(
            incident_id=incident_id,
            fleet_manifest=final_fleet,  # type: ignore[arg-type]
            excluded_unit_ids=list(excluded_units),
            added_resources=added_resources,  # type: ignore[arg-type]
            avoided_corridors=avoided_corridors,
            operational_timeline=final_timeline,  # type: ignore[arg-type]
        )
    )

    _emit_stream_event(
        DispatchConfirmedEvent(
            incident_id=incident_id,
            unit_id=unit_id,
            unit_label=unit_label,
            route_id=route_id,
            authorized_by="COMMANDER",
        )
    )

    response_time_s = _measured_seconds(state["started_at"])
    replan_latency_s = max(float(state.get("replan_latency_s", 0.0001)), 0.0001)
    tool_calls_count = len(state.get("tool_traces", []))
    clean_suffix = re.sub(r"[^A-Za-z0-9]", "", incident_id).upper()[-6:] or "0001"
    audit_id = f"AUD-{site_id.upper()}-{clean_suffix}"

    _emit_stream_event(
        AgentThoughtEvent(
            incident_id=incident_id,
            agent_name="AuditSafety",
            step="compliance_audit_logged",
            summary=(
                f"{format_site_display_name(site_id)} — {unit_label} dispatched on {route_label}; "
                f"[{profile.authority}] HITL-409 compliance archived cleanly."
            ),
        )
    )

    resolved_event = IncidentResolvedEvent(
        incident_id=incident_id,
        response_time_s=response_time_s,
        replan_latency_s=replan_latency_s,
        tool_calls_count=tool_calls_count,
        audit_id=audit_id,
        workers_accounted=profile.total_site_crew,
        casualties=0,
        operational_timeline=final_timeline,  # type: ignore[arg-type]
    )
    _emit_stream_event(resolved_event)

    return {
        "status": "RESOLVED",
        "fleet_manifest": final_fleet,
        "operational_timeline": final_timeline,
        "audit_id": audit_id,
        "resolution": resolved_event.model_dump(mode="json"),
    }


def build_incident_graph(
    checkpointer: BaseCheckpointSaver[Any] | None = None,
) -> Any:
    """Compile and return the 6-node RiskEngine StateGraph with HITL checkpointing."""
    builder = StateGraph(IncidentState)
    builder.add_node("perception", perception_node)
    builder.add_node("risk_analyst", risk_analyst_node)
    builder.add_node("route_navigator", route_navigator_node)
    builder.add_node("hitl_gate", hitl_gate_node)
    builder.add_node("corridor_clearance", corridor_clearance_node)
    builder.add_node("dispatcher_and_audit", dispatcher_and_audit_node)

    builder.add_edge(START, "perception")
    builder.add_edge("perception", "risk_analyst")
    builder.add_edge("risk_analyst", "route_navigator")
    builder.add_edge("route_navigator", "hitl_gate")
    builder.add_conditional_edges(
        "hitl_gate",
        _route_after_hitl,
        {
            "approve": "corridor_clearance",
            "replan": "route_navigator",
            "max_replans_exceeded": END,
        },
    )
    builder.add_edge("corridor_clearance", "dispatcher_and_audit")
    builder.add_edge("dispatcher_and_audit", END)

    active_checkpointer = checkpointer or get_checkpointer()
    return builder.compile(checkpointer=active_checkpointer)


__all__ = [
    "IncidentState",
    "IncidentStatus",
    "MAX_REPLAN_CYCLES",
    "build_incident_graph",
    "build_initial_incident_state",
    "close_checkpointer",
    "configure_checkpointer_for_settings",
    "corridor_clearance_node",
    "dispatcher_and_audit_node",
    "get_checkpointer",
    "hitl_gate_node",
    "open_checkpointer",
    "perception_node",
    "reset_checkpointer",
    "risk_analyst_node",
    "route_navigator_node",
]
