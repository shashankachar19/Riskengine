"""Deterministic telemetry profiles and instrumented geospatial LangChain tools."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
import math
import re
import time
from typing import Any

from langchain_core.tools import tool

from backend.app.routing.sites import SITE_CONFIGS
from backend.app.routing.solver import (
    BlockedPoint,
    ComputedRouteResult,
    InvalidationResult,
    UnknownSiteError,
    compute_route,
    invalidate_edges_near,
)
from backend.app.schemas.protocol import (
    ContingencyType,
    FleetCategory,
    GeoJsonLngLat,
    RouteMode,
)
from backend.app.security.sanitizer import sanitize_text


@dataclass(frozen=True, slots=True)
class SiteTelemetryProfile:
    """Canonical sensor thresholds, responder metadata, and anonymized headcounts."""

    site_id: str
    sensor_id: str
    metric_name: str
    default_reading: float
    threshold_value: float
    extreme_threshold: float
    unit: str
    default_sector: str
    sector_crew: dict[str, int]
    backup_unit_id: str
    backup_unit_label: str
    authority: str
    default_hazard_radius_m: float

    @property
    def total_site_crew(self) -> int:
        """Return aggregated anonymized workforce across all site sectors."""
        return sum(self.sector_crew.values())


SITE_TELEMETRY_PROFILES: dict[str, SiteTelemetryProfile] = {
    "mine-crisis": SiteTelemetryProfile(
        site_id="mine-crisis",
        sensor_id="GEO-SENSOR-402",
        metric_name="slope_displacement",
        default_reading=12.4,
        threshold_value=10.0,
        extreme_threshold=15.0,
        unit="mm",
        default_sector="S4",
        sector_crew={"S1": 25, "S4": 17},
        backup_unit_id="AMB-2",
        backup_unit_label="Ambulance 2",
        authority="DGMS",
        default_hazard_radius_m=75.0,
    ),
    "flood-response": SiteTelemetryProfile(
        site_id="flood-response",
        sensor_id="RADAR-GAUGE-09",
        metric_name="river_discharge",
        default_reading=4820.0,
        threshold_value=3500.0,
        extreme_threshold=4500.0,
        unit="m3/s",
        default_sector="S4",
        sector_crew={"S1": 34, "S4": 24},
        backup_unit_id="AIR-1",
        backup_unit_label="Rescue Helicopter Air-1",
        authority="NDMA",
        default_hazard_radius_m=500.0,
    ),
    "dubai-metro-blue": SiteTelemetryProfile(
        site_id="dubai-metro-blue",
        sensor_id="PIEZO-DUBAI-07",
        metric_name="hydrostatic_pressure",
        default_reading=16.2,
        threshold_value=12.0,
        extreme_threshold=18.0,
        unit="bar",
        default_sector="S4",
        sector_crew={"S1": 38, "S4": 14},
        backup_unit_id="DCD-2",
        backup_unit_label="DCD Tunnel Rescue Unit 2",
        authority="RTA / Dubai Civil Defence (DCD)",
        default_hazard_radius_m=100.0,
    ),
}


FleetModeCapability = str  # "ground" | "staging" | "aerial"

SITE_FLEET_MANIFEST: dict[str, list[dict[str, Any]]] = {
    "mine-crisis": [
        {
            "unit_id": "AMB-2",
            "name": "Ambulance 2",
            "category": "medical",
            "mode_capability": "ground",
            "capacity": 4,
            "equipment": ["Advanced Trauma Kit", "Oxygen Supply", "Stretchers"],
            "base_location": "Pit Head Medical Bay",
        },
        {
            "unit_id": "AMB-1",
            "name": "Ambulance 1 - Backup Trauma",
            "category": "medical",
            "mode_capability": "ground",
            "capacity": 4,
            "equipment": ["Trauma Stabilization", "AED", "Spine Boards"],
            "base_location": "Sector 2 Staging Post",
        },
        {
            "unit_id": "MRS-ALPHA",
            "name": "Mine Rescue Squad Alpha",
            "category": "rescue",
            "mode_capability": "ground",
            "capacity": 8,
            "equipment": ["Slope Stabilization Rig", "Gas Monitors", "Hydraulic Extrication"],
            "base_location": "North Quarry Depot",
        },
        {
            "unit_id": "HUR-3",
            "name": "Heavy Utility Recovery Unit 3",
            "category": "heavy",
            "mode_capability": "staging",
            "capacity": 6,
            "equipment": ["Winch Crane", "Slope Lighting", "Rope Anchors"],
            "base_location": "West Bench Haul Yard",
        },
        {
            "unit_id": "HELI-MINE-1",
            "name": "Medevac Air Support 1",
            "category": "aerial",
            "mode_capability": "aerial",
            "capacity": 6,
            "equipment": ["Rescue Hoist", "Flight Trauma Bay", "Night Vision"],
            "base_location": "Ballari Regional Helipad",
        },
    ],
    "dubai-metro-blue": [
        {
            "unit_id": "DCD-2",
            "name": "DCD Tunnel Rescue Unit 2",
            "category": "medical",
            "mode_capability": "ground",
            "capacity": 6,
            "equipment": ["Hyperbaric Triage Kit", "BA Sets", "Thermal Imaging"],
            "base_location": "Al Ras Khor DCD Station",
        },
        {
            "unit_id": "DCD-4",
            "name": "DCD Rapid Response Unit 4",
            "category": "rescue",
            "mode_capability": "ground",
            "capacity": 5,
            "equipment": ["Confined Space Gear", "Dewatering Pump", "First Aid"],
            "base_location": "Festival City Fire Point",
        },
        {
            "unit_id": "RTA-BUS-1",
            "name": "RTA Emergency Extraction Bus 1",
            "category": "rescue",
            "mode_capability": "ground",
            "capacity": 24,
            "equipment": ["Crew Seating", "Triage Supplies", "TETRA Comms"],
            "base_location": "Nad Al Hamar Transit Yard",
        },
        {
            "unit_id": "DCD-STG-1",
            "name": "DCD Forward Surface Staging Team",
            "category": "heavy",
            "mode_capability": "staging",
            "capacity": 10,
            "equipment": ["Shaft Dewatering Pumps", "Tripod Hoist", "Bulkhead Seals"],
            "base_location": "Creekside Shaft Staging",
        },
        {
            "unit_id": "DUBAI-AIR-1",
            "name": "Dubai Police Air Wing Rescue",
            "category": "aerial",
            "mode_capability": "aerial",
            "capacity": 8,
            "equipment": ["Twin-Turbine Hoist", "Flight Paramedics", "FLIR Pod"],
            "base_location": "Al Minhad Air Base",
        },
    ],
    "flood-response": [
        {
            "unit_id": "SDRF-G1",
            "name": "SDRF Ground Rescue Convoy 1",
            "category": "medical",
            "mode_capability": "ground",
            "capacity": 12,
            "equipment": ["4x4 Utility Truck", "Debris Clearing", "Field Medical"],
            "base_location": "Singtam Advance Staging",
        },
        {
            "unit_id": "SDRF-STG",
            "name": "SDRF Swift-Water & Rope-Bridge Squad",
            "category": "rescue",
            "mode_capability": "staging",
            "capacity": 10,
            "equipment": ["Tyrolean Rope Bridge", "Throw Bags", "PFDs"],
            "base_location": "Chungthang Valley Ridge",
        },
        {
            "unit_id": "NDRF-BOAT",
            "name": "NDRF Inflatable Boat & Bank Team",
            "category": "rescue",
            "mode_capability": "staging",
            "capacity": 14,
            "equipment": ["OBM Inflatable Rafts", "Sonar Locator", "Line Gun"],
            "base_location": "Teesta Barrage South",
        },
        {
            "unit_id": "AIR-1",
            "name": "Rescue Helicopter Air-1",
            "category": "aerial",
            "mode_capability": "aerial",
            "capacity": 8,
            "equipment": ["Twin-Hook Winch", "Mountain Rescue Rig", "ALS Kit"],
            "base_location": "Gangtok Helipad",
        },
        {
            "unit_id": "AIR-2",
            "name": "IAF Mi-17 Backup Chopper",
            "category": "aerial",
            "mode_capability": "aerial",
            "capacity": 20,
            "equipment": ["Heavy Lift Sling", "Dual Hoist", "Weather Radar"],
            "base_location": "Bagdogra Airbase",
        },
    ],
}


@dataclass(frozen=True, slots=True)
class ToolTraceRecord:
    """Measured telemetry trace for one deterministic tool invocation."""

    tool_name: str
    args_summary: str
    result_summary: str
    latency_ms: float

    def to_dict(self) -> dict[str, Any]:
        """Serialize trace cleanly for JSON checkpoint storage."""
        return {
            "tool_name": self.tool_name,
            "args_summary": self.args_summary,
            "result_summary": self.result_summary,
            "latency_ms": self.latency_ms,
        }


def get_site_telemetry_profile(site_id: str) -> SiteTelemetryProfile:
    """Return site telemetry profile or raise UnknownSiteError."""
    profile = SITE_TELEMETRY_PROFILES.get(site_id)
    if profile is None:
        known = ", ".join(sorted(SITE_CONFIGS.keys()))
        raise UnknownSiteError(
            f"Unknown site_id '{site_id}'. Configured sites: {known}."
        )
    return profile


def _measured_latency_ms(started_counter: float) -> float:
    """Preserve sub-millisecond precision so valid timings never round to 0.0."""
    elapsed_ms = (time.perf_counter() - started_counter) * 1000.0
    return max(round(elapsed_ms, 4), 0.0001)


def _sanitized_trace(
    tool_name: str,
    args_summary: str,
    result_summary: str,
    latency_ms: float,
) -> ToolTraceRecord:
    """Construct a ToolTraceRecord guaranteed free of raw PII."""
    clean_args = sanitize_text(args_summary).text
    clean_result = sanitize_text(result_summary).text
    return ToolTraceRecord(
        tool_name=tool_name,
        args_summary=clean_args,
        result_summary=clean_result,
        latency_ms=latency_ms,
    )


def run_query_exposed_personnel(
    site_id: str,
    hazard_zone: str = "S4",
) -> tuple[dict[str, Any], ToolTraceRecord]:
    """Return anonymized personnel exposure counts (zero PII) with timing."""
    t0 = time.perf_counter()
    profile = get_site_telemetry_profile(site_id)
    zone_key = sanitize_text(hazard_zone.strip() or profile.default_sector).text
    exposed_count = profile.sector_crew.get(
        zone_key, profile.sector_crew[profile.default_sector]
    )
    report = {
        "site_id": site_id,
        "sector_id": zone_key,
        "exposed_crew_count": exposed_count,
        "total_site_crew": profile.total_site_crew,
        "compliance_authority": profile.authority,
    }
    latency_ms = _measured_latency_ms(t0)
    trace = _sanitized_trace(
        tool_name="query_exposed_personnel",
        args_summary=f"site_id={site_id}, hazard_zone={zone_key}",
        result_summary=(
            f"exposed={exposed_count} anonymized personnel; "
            f"total_site_crew={profile.total_site_crew}"
        ),
        latency_ms=latency_ms,
    )
    return report, trace


def run_invalidate_edges_near(
    site_id: str,
    lng: float,
    lat: float,
    radius_m: float = 75.0,
) -> tuple[InvalidationResult, ToolTraceRecord]:
    """Run Module 1 road-edge invalidation and capture measured latency."""
    t0 = time.perf_counter()
    result = invalidate_edges_near(
        site_id=site_id,
        lng=lng,
        lat=lat,
        radius_m=radius_m,
    )
    latency_ms = _measured_latency_ms(t0)
    trace = ToolTraceRecord(
        tool_name="invalidate_edges_near",
        args_summary=(
            f"site_id={site_id}, coord=[{lng:.5f}, {lat:.5f}], "
            f"radius_m={radius_m:.1f}"
        ),
        result_summary=(
            f"invalidated={result.invalidated_edges_count} edge(s); "
            f"snapped={list(result.snapped_blockage_lnglat)}"
        ),
        latency_ms=latency_ms,
    )
    return result, trace


def _normalize_unit_token(value: str) -> str:
    """Normalize a unit ID or display label for case-insensitive matching."""
    return re.sub(r"[^a-z0-9]+", " ", value.lower()).strip()


def _is_unit_excluded(
    unit_id: str,
    unit_label: str,
    excluded_units: Sequence[str] | None,
) -> bool:
    """Return True when unit matches any excluded identifier or phrase."""
    if not excluded_units:
        return False
    norm_id = _normalize_unit_token(unit_id)
    norm_label = _normalize_unit_token(unit_label)
    for raw_item in excluded_units:
        norm_ex = _normalize_unit_token(str(raw_item))
        if not norm_ex:
            continue
        if norm_ex == norm_id or norm_ex == norm_label:
            return True
        if len(norm_ex) >= 4 and (
            re.search(rf"(?<![a-z0-9]){re.escape(norm_ex)}(?![a-z0-9])", norm_label)
            or re.search(rf"(?<![a-z0-9]){re.escape(norm_ex)}(?![a-z0-9])", norm_id)
        ):
            return True
    return False


def _normalize_added_asset(
    idx: int,
    spec: dict[str, Any],
) -> dict[str, Any]:
    """Convert an AddedResourceSpec dict into a full FleetUnitState-compatible record."""
    cat_raw = str(spec.get("category", "rescue")).strip().lower()
    category: FleetCategory = (
        cat_raw  # type: ignore[assignment]
        if cat_raw in ("medical", "rescue", "heavy", "aerial")
        else "rescue"
    )
    mode_raw = str(spec.get("mode_capability", "ground")).strip().lower()
    mode_cap = (
        mode_raw
        if mode_raw in ("ground", "staging", "aerial")
        else ("aerial" if category == "aerial" else "ground")
    )
    clean_name = sanitize_text(" ".join(str(spec.get("name", f"Mutual-Aid Unit {idx}")).split())).text
    clean_note = sanitize_text(str(spec.get("note", "Requested by commander"))).text
    return {
        "unit_id": f"CMD-ADD-{idx}",
        "name": clean_name or f"Mutual-Aid Unit {idx}",
        "category": category,
        "mode_capability": mode_cap,
        "status": "NEWLY_DEPLOYED",
        "capacity": max(1, int(spec.get("capacity", 6) or 6)),
        "equipment": ["Mutual-Aid Mutual Dispatch", f"{category.capitalize()} Kit"],
        "base_location": "Forward Mutual-Aid Staging",
        "added_by_commander": True,
        "reason": clean_note or "Commander natural-language deployment",
    }


def get_site_fleet_manifest(
    site_id: str,
    added_resources: Sequence[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Return full structured fleet manifest copies including commander additions."""
    get_site_telemetry_profile(site_id)
    base = [dict(item) for item in SITE_FLEET_MANIFEST.get(site_id, [])]
    if added_resources:
        for idx, spec in enumerate(added_resources, start=1):
            base.append(_normalize_added_asset(idx, dict(spec)))
    return base


def build_site_fleet_states(
    site_id: str,
    *,
    excluded_unit_ids: Sequence[str] | None = None,
    added_resources: Sequence[dict[str, Any]] | None = None,
    selected_unit_id: str | None = None,
    is_dispatched: bool = False,
) -> list[dict[str, Any]]:
    """Construct complete FleetUnitState entries tracking AVAILABLE, DISPATCHED, STUCK, and NEWLY_DEPLOYED."""
    manifest = get_site_fleet_manifest(site_id, added_resources=added_resources)
    exclusions = [str(u).strip() for u in (excluded_unit_ids or []) if str(u).strip()]
    selected_norm = _normalize_unit_token(selected_unit_id or "")

    rows: list[dict[str, Any]] = []
    for asset in manifest:
        added_flag = bool(asset.get("added_by_commander", False))
        uid = str(asset["unit_id"])
        name = str(asset["name"])
        is_excluded = is_asset_excluded(asset, exclusions)
        is_selected = bool(
            selected_norm
            and (
                _normalize_unit_token(uid) == selected_norm
                or _normalize_unit_token(name) == selected_norm
            )
        )
        if is_excluded:
            status = "STUCK"
            reason = "Marked unavailable / stuck in commander directive"
        elif added_flag:
            status = "NEWLY_DEPLOYED"
            reason = str(asset.get("reason") or "Deployed via commander directive")
        elif is_selected and is_dispatched:
            status = "DISPATCHED"
            reason = "Authorized under HITL-409 bypass corridor"
        else:
            status = "AVAILABLE"
            reason = ""

        rows.append(
            {
                "unit_id": uid,
                "name": name,
                "category": str(asset.get("category", "rescue")),
                "mode_capability": str(asset.get("mode_capability", "ground")),
                "status": status,
                "capacity": int(asset.get("capacity", 6)),
                "equipment": list(asset.get("equipment", [])),
                "base_location": str(asset.get("base_location", "Staging Base")),
                "added_by_commander": added_flag,
                "reason": reason,
            }
        )
    return rows


def find_fleet_asset(
    site_id: str,
    unit_identifier: str,
    added_resources: Sequence[dict[str, Any]] | None = None,
) -> dict[str, Any] | None:
    """Resolve an asset from fleet manifest (including additions) by unit_id or name."""
    norm_target = _normalize_unit_token(unit_identifier)
    if not norm_target:
        return None
    manifest = get_site_fleet_manifest(site_id, added_resources=added_resources)
    for asset in manifest:
        if (
            _normalize_unit_token(asset["unit_id"]) == norm_target
            or _normalize_unit_token(asset["name"]) == norm_target
        ):
            return dict(asset)
    for asset in manifest:
        if (
            norm_target in _normalize_unit_token(asset["name"])
            or _normalize_unit_token(asset["name"]) in norm_target
        ):
            return dict(asset)
    return None


def is_asset_excluded(
    asset: dict[str, Any],
    excluded_units: Sequence[str] | None,
) -> bool:
    """Return True if an asset matches any excluded identifier or phrase."""
    return _is_unit_excluded(asset["unit_id"], asset["name"], excluded_units)


def run_query_available_fleet(
    site_id: str,
    excluded_unit_ids: Sequence[str] | None = None,
    added_resources: Sequence[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], ToolTraceRecord]:
    """Return unexcluded site fleet assets cleanly with measured latency trace."""
    t0 = time.perf_counter()
    manifest = get_site_fleet_manifest(site_id, added_resources=added_resources)
    exclusions = [str(u).strip() for u in (excluded_unit_ids or []) if str(u).strip()]
    available = [
        asset for asset in manifest if not is_asset_excluded(asset, exclusions)
    ]
    latency_ms = _measured_latency_ms(t0)
    trace = _sanitized_trace(
        tool_name="query_available_fleet",
        args_summary=f"site_id={site_id}, excluded={len(exclusions)}, added={len(added_resources or [])}",
        result_summary=(
            f"available={len(available)}/{len(manifest)} asset(s): "
            + ", ".join(asset["unit_id"] for asset in available)
        ),
        latency_ms=latency_ms,
    )
    return available, trace


def run_update_fleet_manifest(
    site_id: str,
    *,
    excluded_unit_ids: Sequence[str] | None = None,
    added_resources: Sequence[dict[str, Any]] | None = None,
    selected_unit_id: str | None = None,
    is_dispatched: bool = False,
) -> tuple[list[dict[str, Any]], ToolTraceRecord]:
    """Mutate and snapshot incident fleet manifest with instrumented timing trace."""
    t0 = time.perf_counter()
    states = build_site_fleet_states(
        site_id,
        excluded_unit_ids=excluded_unit_ids,
        added_resources=added_resources,
        selected_unit_id=selected_unit_id,
        is_dispatched=is_dispatched,
    )
    stuck_count = sum(1 for s in states if s["status"] == "STUCK")
    new_count = sum(1 for s in states if s["status"] == "NEWLY_DEPLOYED")
    latency_ms = _measured_latency_ms(t0)
    trace = _sanitized_trace(
        tool_name="update_fleet_manifest",
        args_summary=(
            f"site_id={site_id}, excluded={len(excluded_unit_ids or [])}, "
            f"added={len(added_resources or [])}"
        ),
        result_summary=(
            f"total={len(states)} unit(s), newly_deployed={new_count}, "
            f"stuck={stuck_count}, active={selected_unit_id or 'pending'}"
        ),
        latency_ms=latency_ms,
    )
    return states, trace


def build_operational_timeline(
    *,
    site_id: str,
    sensor_id: str,
    reading_value: float,
    threshold_value: float,
    unit: str,
    exposed_crew_count: int,
    route_label: str,
    distance_km: float,
    route_eta_seconds: float,
    route_mode: RouteMode,
    unit_label: str,
    unit_capacity: int,
    replan_count: int,
    status: str,
    tool_traces: Sequence[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Build chronological Dual-Clock timeline separating server AI latency from field ops."""
    profile = get_site_telemetry_profile(site_id)
    traces = list(tool_traces or [])

    perception_ms = sum(
        float(tr.get("latency_ms", 0.0))
        for tr in traces
        if tr.get("tool_name") in {"query_exposed_personnel"}
    )
    if perception_ms <= 0.0:
        perception_ms = 0.25

    routing_ms = sum(
        float(tr.get("latency_ms", 0.0))
        for tr in traces
        if tr.get("tool_name") in {"query_available_fleet", "invalidate_edges_near", "compute_route", "update_fleet_manifest"}
    )
    if routing_ms <= 0.0:
        routing_ms = 1.5

    ai_solve_offset_s = round((perception_ms + routing_ms) / 1000.0, 3)

    hitl_review_s = round(25.0 + max(0, replan_count) * 20.0, 1)
    mob_lag_s = 45.0
    mob_offset_s = round(hitl_review_s + mob_lag_s, 1)
    arrival_offset_s = round(mob_offset_s + max(0.0, float(route_eta_seconds)), 1)

    safe_capacity = max(1, int(unit_capacity or 6))
    extraction_waves = max(1, math.ceil(max(1, int(exposed_crew_count)) / safe_capacity))
    seconds_per_wave = 120.0 if route_mode == "aerial" else 180.0
    extraction_ops_s = round(extraction_waves * seconds_per_wave, 1)
    extraction_done_s = round(arrival_offset_s + extraction_ops_s, 1)

    is_resolved = status == "RESOLVED"
    entries: list[dict[str, Any]] = [
        {
            "phase": "field_breach",
            "offset_seconds": 0.0,
            "label": "Hazard Sensor Breach Detected",
            "detail": (
                f"{sensor_id} crossed {reading_value:g} {unit} "
                f"(limit {threshold_value:g} {unit}); {exposed_crew_count} crew exposed."
            ),
            "source": "FIELD_OPS",
            "measured_ai_ms": None,
        },
        {
            "phase": "ai_perception_risk",
            "offset_seconds": round(perception_ms / 1000.0, 4),
            "label": "AI Perception & Exposure Audit",
            "detail": (
                f"Quantified {exposed_crew_count} anonymized Sector {profile.default_sector} "
                f"personnel across {profile.authority} baseline."
            ),
            "source": "AI_COMPUTE",
            "measured_ai_ms": round(perception_ms, 3),
        },
        {
            "phase": "ai_fleet_routing",
            "offset_seconds": ai_solve_offset_s,
            "label": (
                f"AI Constraint Replan (Cycle #{replan_count})"
                if replan_count > 0
                else "AI Fleet & Road-Graph Solve"
            ),
            "detail": (
                f"Solved {route_label} ({distance_km:.2f} km, graph ETA {route_eta_seconds:.0f}s) "
                f"and assigned {unit_label}."
            ),
            "source": "AI_COMPUTE",
            "measured_ai_ms": round(routing_ms, 3),
        },
        {
            "phase": "field_hitl_signoff",
            "offset_seconds": hitl_review_s,
            "label": (
                "Commander HITL-409 Authorization"
                if is_resolved
                else "Pending Commander HITL-409 Review"
            ),
            "detail": (
                f"HITL safety sign-off verified for {unit_label} ({replan_count} replan cycle(s))."
                if is_resolved
                else f"Awaiting safety officer approval before mobilizing {unit_label}."
            ),
            "source": "FIELD_OPS",
            "measured_ai_ms": None,
        },
        {
            "phase": "field_mobilization",
            "offset_seconds": mob_offset_s,
            "label": "Responder Unit Mobilized",
            "detail": f"{unit_label} geared up and cleared depot exit ({int(mob_lag_s)}s dispatch lag).",
            "source": "FIELD_OPS",
            "measured_ai_ms": None,
        },
        {
            "phase": "field_transit_arrival",
            "offset_seconds": arrival_offset_s,
            "label": "On-Site Arrival at Hazard Sector",
            "detail": (
                f"Completed {distance_km:.2f} km ({route_mode} corridor) per calibrated "
                f"OSM graph ETA ({route_eta_seconds:.0f}s transit)."
            ),
            "source": "FIELD_OPS",
            "measured_ai_ms": None,
        },
        {
            "phase": "field_extraction_complete",
            "offset_seconds": extraction_done_s,
            "label": "Exposed Crew Extraction Complete",
            "detail": (
                f"Secured {exposed_crew_count} crew in {extraction_waves} wave(s) "
                f"(cap {safe_capacity}/trip; ~{extraction_ops_s:.0f}s field extraction)."
            ),
            "source": "FIELD_OPS",
            "measured_ai_ms": None,
        },
    ]
    entries.sort(key=lambda item: (float(item["offset_seconds"]), 0 if item["source"] == "AI_COMPUTE" else 1))
    return entries


def has_available_ground_unit(
    site_id: str,
    excluded_units: Sequence[str] | None = None,
) -> bool:
    """Return True if at least one ground fleet responder remains unexcluded."""
    manifest = SITE_FLEET_MANIFEST.get(site_id, [])
    ground_assets = [a for a in manifest if a["mode_capability"] == "ground"]
    if not ground_assets:
        return True
    return any(not is_asset_excluded(asset, excluded_units) for asset in ground_assets)


def resolve_responder_for_route(
    site_id: str,
    mode: RouteMode,
    contingency_type: ContingencyType = "none",
    excluded_units: Sequence[str] | None = None,
) -> tuple[str, str]:
    """Return `(unit_id, unit_label)` from `SITE_FLEET_MANIFEST` matching mode and exclusions."""
    manifest = SITE_FLEET_MANIFEST.get(site_id, [])
    if manifest:
        primary_cap = (
            "aerial"
            if mode == "aerial"
            else (
                "staging"
                if contingency_type == "staging_extraction"
                else "ground"
            )
        )
        fallback_order = [primary_cap]
        if primary_cap == "ground":
            fallback_order.extend(["staging", "aerial"])
        elif primary_cap == "staging":
            fallback_order.extend(["ground", "aerial"])
        else:
            fallback_order.extend(["staging", "ground"])

        for cap in fallback_order:
            for asset in manifest:
                if asset["mode_capability"] == cap and not is_asset_excluded(asset, excluded_units):
                    return asset["unit_id"], asset["name"]

        # Graceful fallback if every asset was explicitly excluded
        cap_assets = [a for a in manifest if a["mode_capability"] == primary_cap]
        fallback_asset = cap_assets[-1] if cap_assets else manifest[-1]
        return fallback_asset["unit_id"], fallback_asset["name"]

    profile = get_site_telemetry_profile(site_id)
    return profile.backup_unit_id, profile.backup_unit_label


def run_compute_route(
    site_id: str,
    origin: GeoJsonLngLat,
    destination: GeoJsonLngLat,
    blocked_points: list[BlockedPoint] | None = None,
    allow_aerial_fallback: bool = True,
    avoid_keywords: list[str] | None = None,
    allow_staging_contingency: bool = False,
    penalized_edges: (
        Sequence[tuple[int, int, int]]
        | Sequence[Sequence[tuple[int, int, int]]]
        | None
    ) = None,
) -> tuple[ComputedRouteResult, ToolTraceRecord]:
    """Run Module 1 weighted A* solver cleanly with measured latency trace."""
    t0 = time.perf_counter()
    points = blocked_points or []
    keywords = [kw.strip() for kw in (avoid_keywords or []) if kw and kw.strip()]
    result = compute_route(
        site_id=site_id,
        origin_lnglat=origin,
        dest_lnglat=destination,
        blocked_points=points,
        allow_aerial_fallback=allow_aerial_fallback,
        avoid_keywords=keywords,
        allow_staging_contingency=allow_staging_contingency,
        penalized_edges=penalized_edges,
    )
    latency_ms = _measured_latency_ms(t0)
    trace = _sanitized_trace(
        tool_name="compute_route",
        args_summary=(
            f"site_id={site_id}, blocked_points={len(points)}, "
            f"aerial_fallback={allow_aerial_fallback}, "
            f"staging_contingency={allow_staging_contingency}, "
            f"avoid_keywords={len(keywords)}, "
            f"penalized_routes={len(penalized_edges) if penalized_edges else 0}"
        ),
        result_summary=(
            f"mode={result.mode}, contingency={result.contingency_type}, "
            f"distance_km={result.distance_km}, eta_s={result.eta_seconds}, "
            f"blocked_edges={result.blocked_edges_count}"
        ),
        latency_ms=latency_ms,
    )
    return result, trace


@tool("query_exposed_personnel")
def query_exposed_personnel(
    site_id: str,
    hazard_zone: str = "S4",
) -> dict[str, Any]:
    """Return anonymized personnel exposure headcounts for a hazard sector."""
    report, _trace = run_query_exposed_personnel(
        site_id=site_id,
        hazard_zone=hazard_zone,
    )
    return report


@tool("invalidate_edges_near")
def invalidate_edges_near_tool(
    site_id: str,
    lng: float,
    lat: float,
    radius_m: float = 75.0,
) -> dict[str, Any]:
    """Identify road graph edges intersecting a hazard perimeter [lng, lat]."""
    res, _trace = run_invalidate_edges_near(
        site_id=site_id,
        lng=lng,
        lat=lat,
        radius_m=radius_m,
    )
    return {
        "site_id": res.site_id,
        "radius_m": res.radius_m,
        "invalidated_edges_count": res.invalidated_edges_count,
        "snapped_blockage_lnglat": list(res.snapped_blockage_lnglat),
    }


@tool("compute_route")
def compute_route_tool(
    site_id: str,
    origin_lng: float,
    origin_lat: float,
    dest_lng: float,
    dest_lat: float,
    blocked_points: list[dict[str, float]] | None = None,
    allow_aerial_fallback: bool = True,
) -> dict[str, Any]:
    """Compute a dynamic ground bypass or aerial fallback route on site graphs."""
    parsed_blocks = [
        BlockedPoint(
            lng=float(pt["lng"]),
            lat=float(pt["lat"]),
            radius_m=float(pt.get("radius_m", 75.0)),
        )
        for pt in (blocked_points or [])
    ]
    res, _trace = run_compute_route(
        site_id=site_id,
        origin=(origin_lng, origin_lat),
        destination=(dest_lng, dest_lat),
        blocked_points=parsed_blocks,
        allow_aerial_fallback=allow_aerial_fallback,
    )
    return {
        "route_id": res.route_id,
        "route_label": res.route_label,
        "distance_km": res.distance_km,
        "eta_seconds": res.eta_seconds,
        "mode": res.mode,
        "blocked_edges_count": res.blocked_edges_count,
        "ground_reachable": res.ground_reachable,
        "waypoints_count": len(res.coordinates),
    }


@tool("query_available_fleet")
def query_available_fleet(
    site_id: str,
    excluded_unit_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Return available emergency responder fleet manifest excluding unavailable assets."""
    assets, _trace = run_query_available_fleet(
        site_id=site_id,
        excluded_unit_ids=excluded_unit_ids,
    )
    return {
        "site_id": site_id,
        "available_count": len(assets),
        "assets": assets,
    }


ALL_AGENT_TOOLS = [
    query_exposed_personnel,
    query_available_fleet,
    invalidate_edges_near_tool,
    compute_route_tool,
]
