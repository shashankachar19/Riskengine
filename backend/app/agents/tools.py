"""Deterministic telemetry profiles and instrumented geospatial LangChain tools."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
import math
import re
import time
from typing import Any
from uuid import uuid4

from langchain_core.tools import tool

from backend.app.routing.sites import SITE_CONFIGS
from backend.app.routing.solver import (
    BlockedPoint,
    ComputedRouteResult,
    InvalidationResult,
    UnknownSiteError,
    compute_route,
    haversine_m,
    invalidate_edges_near,
    point_to_route_distance_m,
    snap_coordinate_to_road_network,
)
from backend.app.schemas.protocol import (
    ContingencyType,
    FleetCategory,
    GeoJsonLngLat,
    RouteMode,
)
from backend.app.security.guardrails import evaluate_citizen_guardrail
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
    citizen_reports: Sequence[dict[str, Any]] | None = None,
    corridor_clearance: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Build chronological Dual-Clock timeline separating server AI latency from field ops."""
    profile = get_site_telemetry_profile(site_id)
    traces = list(tool_traces or [])
    reports = list(citizen_reports or [])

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

    if reports:
        citizen_ms = sum(
            float(tr.get("latency_ms", 0.0))
            for tr in traces
            if tr.get("tool_name") in {"ingest_citizen_report", "validate_corridor_impact"}
        )
        if citizen_ms <= 0.0:
            citizen_ms = 0.8
        impacted_count = sum(1 for r in reports if r.get("corridor_impacted"))
        verified_cnt = sum(1 for r in reports if r.get("verified", True))
        latest = reports[-1]
        latest_conf_pct = round(float(latest.get("confidence_score", 0.85)) * 100)
        citizen_field_offset = round(max(12.0, hitl_review_s - 6.0), 1)
        entries.extend(
            [
                {
                    "phase": "citizen_intel_report",
                    "offset_seconds": citizen_field_offset,
                    "label": "Citizen / Field Obstruction Reported",
                    "detail": (
                        f"{latest.get('channel_source', 'FIELD FEED')} "
                        f"[{latest_conf_pct}%]: "
                        f"{latest.get('sanitized_report', 'Road obstruction logged')} "
                        f"({latest.get('status_label', 'MONITORED')})."
                    ),
                    "source": "FIELD_OPS",
                    "measured_ai_ms": None,
                },
                {
                    "phase": "ai_citizen_intel_validation",
                    "offset_seconds": round(citizen_field_offset + max(0.05, citizen_ms / 1000.0), 3),
                    "label": "AI CitizenIntel Confidence & Corridor Audit",
                    "detail": (
                        f"PII-scrubbed {len(reports)} report(s) ({verified_cnt} verified >=75%); "
                        f"{impacted_count} impacted corridor (dist {float(latest.get('distance_to_route_m', 0.0)):.0f}m)."
                    ),
                    "source": "AI_COMPUTE",
                    "measured_ai_ms": round(citizen_ms, 3),
                },
            ]
        )

    if corridor_clearance is not None:
        clearance_ms = sum(
            float(tr.get("latency_ms", 0.0))
            for tr in traces
            if tr.get("tool_name") in {"compute_route_lac_sectors", "dispatch_corridor_clearance"}
        )
        if clearance_ms <= 0.0:
            clearance_ms = 1.1
        lac_count = len(corridor_clearance.get("lac_sectors") or [])
        preemptions = int(
            corridor_clearance.get(
                "signals_preempted",
                corridor_clearance.get("signal_preemptions_count", 0),
            )
        )
        dms_cnt = int(corridor_clearance.get("dms_gantries_updated", 0))
        time_saved_s = float(corridor_clearance.get("estimated_time_saved_s", 0.0))
        escort_ref = str(corridor_clearance.get("escort_dispatch_ref", "") or "").strip()
        channel_names = ", ".join(
            str(ch.get("agency", ""))
            for ch in (corridor_clearance.get("clearance_channels") or [])[:3]
            if ch.get("agency")
        )
        metrics_note = (
            f"{preemptions} signal(s) preempted, {dms_cnt} DMS gantries, ~{time_saved_s:.0f}s transit saved"
            + (f", escort {escort_ref}" if escort_ref else "")
        )
        entries.extend(
            [
                {
                    "phase": "ai_corridor_clearance_plan",
                    "offset_seconds": round(hitl_review_s + max(0.05, clearance_ms / 1000.0), 3),
                    "label": "AI Telecom LAC & Preemption Sectorization",
                    "detail": (
                        f"Partitioned route into {lac_count} sequential LAC sectors; planned {metrics_note}."
                    ),
                    "source": "AI_COMPUTE",
                    "measured_ai_ms": round(clearance_ms, 3),
                },
                {
                    "phase": "corridor_clearance_propagated",
                    "offset_seconds": round(hitl_review_s + 12.0, 1),
                    "label": f"Corridor Clearance & LAC Broadcast Propagated across {lac_count} sectors",
                    "detail": (
                        f"{metrics_note}. Active broadcasts: {channel_names or corridor_clearance.get('authority', profile.authority)}."
                    ),
                    "source": "FIELD_OPS",
                    "measured_ai_ms": None,
                },
            ]
        )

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


SITE_CITIZEN_CHANNELS: dict[str, str] = {
    "dubai-metro-blue": "RTA MADINATI",
    "flood-response": "ERSS DIAL-112",
    "mine-crisis": "PIT RADIO",
}

SITE_LAC_PROFILES: dict[str, dict[str, Any]] = {
    "dubai-metro-blue": {
        "lac_prefix": "LAC-4242",
        "cell_prefix": "CELL-4242",
        "sector_names": [
            "Festival City Approach Sector",
            "Ras Al Khor Creek Crossing",
            "Nad Al Hamar Arterial Sector",
            "Intl City 1 Tunnel Portal",
        ],
        "radius_m": 650.0,
    },
    "flood-response": {
        "lac_prefix": "LAC-4041",
        "cell_prefix": "CELL-4041",
        "sector_names": [
            "Chungthang Spillway Sector",
            "Teesta Valley Bridge Approach",
            "North Sikkim Highway Staging",
        ],
        "radius_m": 780.0,
    },
    "mine-crisis": {
        "lac_prefix": "LAC-4045",
        "cell_prefix": "CELL-4045",
        "sector_names": [
            "Pit Head Weighbridge Sector",
            "Sandur Main Haulage Ramp",
            "North Bench Quarry Approach",
        ],
        "radius_m": 520.0,
    },
}


def get_citizen_intake_channel(site_id: str) -> str:
    """Return canonical jurisdiction intake channel label for site_id."""
    get_site_telemetry_profile(site_id)
    return SITE_CITIZEN_CHANNELS.get(site_id, "FIELD REPORT")


_VALID_CITIZEN_HAZARD_TYPES = (
    "vehicle_obstruction",
    "debris",
    "flooding",
    "structural_crack",
)
_NOISE_SPOOF_KEYWORDS = (
    "rumor",
    "unconfirmed",
    "maybe",
    "prank",
    "fake",
    "test ping",
    "unclear",
    "someone said",
    "spam",
    "hoax",
)
_CORROBORATING_HAZARD_KEYWORDS = (
    "block",
    "stall",
    "stalled",
    "tanker",
    "jackknifed",
    "truck",
    "crash",
    "rollover",
    "boulder",
    "landslide",
    "debris",
    "flood",
    "water",
    "submerged",
    "crack",
    "fissure",
    "collapse",
    "lane",
    "ramp",
    "highway",
    "bridge",
    "sector",
    "road",
    "approach",
    "corridor",
    "conveyor",
    "berm",
    "spilled",
    "obstruction",
    "e44",
    "nh",
    "bench",
    "crane",
    "counterweight",
    "excavator",
    "breakdown",
    "barrier",
    "fender",
    "bender",
    "shoulder",
)


def normalize_citizen_channel(site_id: str, raw_channel: str | None) -> str:
    """Normalize custom or default channel_source into a clean canonical label."""
    canonical = get_citizen_intake_channel(site_id)
    if not raw_channel or not raw_channel.strip():
        return canonical
    cleaned = sanitize_text(" ".join(raw_channel.split())).text.strip()
    lower = cleaned.lower()
    if "police" in lower or "eye" in lower:
        return "DUBAI POLICE EYE" if site_id == "dubai-metro-blue" else cleaned.upper()[:64]
    if "madinati" in lower or "rta" in lower or "dubai" in lower:
        return "RTA MADINATI"
    if "112" in lower or "erss" in lower or "district" in lower:
        return "ERSS DIAL-112"
    if "pit" in lower or "haul" in lower or "tablet" in lower or "radio" in lower:
        return "PIT RADIO"
    return cleaned.upper()[:64]


def _normalize_hazard_type(raw_hazard_type: str | None) -> str:
    """Normalize incoming hazard_type string to one of the 4 canonical literals."""
    val = str(raw_hazard_type or "vehicle_obstruction").strip().lower()
    if val in _VALID_CITIZEN_HAZARD_TYPES:
        return val
    return "vehicle_obstruction"


def _score_citizen_report_confidence(
    *,
    site_id: str,
    channel: str,
    sanitized_report: str,
    hazard_type: str,
    media_ref: str | None,
    reporter_contact_redacted: bool,
    has_route_pts: bool,
    dist_m: float,
    impact_threshold_m: float,
    snap_gap_m: float,
) -> tuple[float, list[str]]:
    """Compute deterministic anti-spoofing confidence score (0..1) and signals."""
    signals: list[str] = []
    if channel == "DUBAI POLICE EYE":
        score = 0.48
        signals.append("Dubai Police Eye Verified Feed")
    elif channel == "ERSS DIAL-112":
        score = 0.46
        signals.append("ERSS Dial-112 Dispatch Channel")
    elif channel == "PIT RADIO":
        score = 0.46
        signals.append("Pit Dispatch Radio Telemetry")
    elif channel == "RTA MADINATI":
        score = 0.44
        signals.append("RTA Madinati Official Channel")
    else:
        score = 0.24

    if has_route_pts and dist_m <= 60.0:
        score += 0.25
        signals.append("Route Proximity <= 60m")
    elif has_route_pts and dist_m <= impact_threshold_m:
        score += 0.22
        signals.append("Corridor Buffer Intersection")
    elif snap_gap_m <= 1500.0:
        score += 0.12
        signals.append("Calibrated Site Bounding Snap")
    else:
        score += 0.06

    if site_id in SITE_TELEMETRY_PROFILES:
        score += 0.06
        signals.append("Active Site Sensor Zone Match")

    lower_txt = sanitized_report.lower()
    has_noise_marker = any(tok in lower_txt for tok in _NOISE_SPOOF_KEYWORDS)
    has_hazard_kw = any(kw in lower_txt for kw in _CORROBORATING_HAZARD_KEYWORDS)

    if has_noise_marker:
        score -= 0.24
    elif has_hazard_kw and len(sanitized_report.strip()) >= 16:
        score += 0.18
        signals.append(f"Corroborated {hazard_type.replace('_', ' ').title()}")
    elif not (media_ref and media_ref.strip()):
        score -= 0.14

    if media_ref and media_ref.strip():
        score += 0.10
        signals.append("Media Artifact Attached")

    if reporter_contact_redacted:
        score += 0.04
        signals.append("PII-Scoped Reporter ID")

    bounded = round(max(0.05, min(0.99, score)), 2)
    return bounded, signals


def run_ingest_citizen_report(
    *,
    site_id: str,
    coord: GeoJsonLngLat,
    sanitized_report: str,
    channel_source: str | None = None,
    source_mode: str = "manual",
    radius_m: float = 100.0,
    hazard_type: str = "vehicle_obstruction",
    media_ref: str | None = None,
    reporter_contact_redacted: bool = False,
    pii_redactions_count: int = 0,
    report_id: str | None = None,
    guardrail_blocked: bool = False,
    guardrail_reason: str = "",
) -> tuple[dict[str, Any], ToolTraceRecord]:
    """Snap a sanitized citizen field report to the site road graph with timing trace."""
    t0 = time.perf_counter()
    channel = normalize_citizen_channel(site_id, channel_source)
    snapped_coord = snap_coordinate_to_road_network(site_id, float(coord[0]), float(coord[1]))
    cit_guard = evaluate_citizen_guardrail(sanitized_report)
    is_blocked = bool(guardrail_blocked or not cit_guard.allowed)
    blocked_reason = guardrail_reason or (cit_guard.reason_code if not cit_guard.allowed else "")
    safe_summary = sanitize_text(" ".join(sanitized_report.split())).text
    clean_hazard_type = _normalize_hazard_type(hazard_type)
    clean_media_ref = (
        sanitize_text(" ".join(str(media_ref).split())).text[:160]
        if media_ref and str(media_ref).strip()
        else None
    )
    rid = report_id or f"CR-{uuid4().hex[:6].upper()}"
    clean_mode = "auto_feed" if source_mode == "auto_feed" else "manual"

    record: dict[str, Any] = {
        "report_id": rid,
        "site_id": site_id,
        "channel_source": channel,
        "source_mode": clean_mode,
        "coord": (round(float(coord[0]), 6), round(float(coord[1]), 6)),
        "snapped_coord": snapped_coord,
        "radius_m": round(float(radius_m), 1),
        "sanitized_report": safe_summary,
        "reporter_contact_redacted": bool(reporter_contact_redacted),
        "pii_redactions_count": max(0, int(pii_redactions_count)),
        "corridor_impacted": False,
        "distance_to_route_m": 0.0,
        "invalidated_edges_count": 0,
        "impacted_road_names": [],
        "hazard_type": clean_hazard_type,
        "media_ref": clean_media_ref,
        "verified": False,
        "confidence_score": 0.0,
        "corroborating_signals": [blocked_reason] if is_blocked else [],
        "status_label": "PENDING CORRIDOR CHECK",
        "reported_at": datetime.now(timezone.utc).isoformat(),
    }
    latency_ms = _measured_latency_ms(t0)
    trace = _sanitized_trace(
        tool_name="ingest_citizen_report",
        args_summary=(
            f"site_id={site_id}, channel={channel}, hazard_type={clean_hazard_type}, "
            f"mode={clean_mode}, coord=[{coord[0]:.5f}, {coord[1]:.5f}]"
        ),
        result_summary=(
            f"report_id={rid}, snapped=[{snapped_coord[0]:.5f}, {snapped_coord[1]:.5f}], "
            f"pii_redacted={pii_redactions_count}"
        ),
        latency_ms=latency_ms,
    )
    return record, trace


def run_validate_corridor_impact(
    *,
    site_id: str,
    report_record: dict[str, Any],
    active_route_coords: Sequence[GeoJsonLngLat] | None = None,
) -> tuple[dict[str, Any], ToolTraceRecord]:
    """Validate confidence (>= 0.75 gate) and active corridor impact before severing edges."""
    t0 = time.perf_counter()
    raw_coord = report_record["coord"]
    snapped_coord = report_record["snapped_coord"]
    radius_m = float(report_record.get("radius_m", 100.0))
    impact_threshold_m = max(radius_m + 35.0, 140.0)

    route_pts = list(active_route_coords or [])
    if route_pts:
        raw_dist = point_to_route_distance_m(float(raw_coord[0]), float(raw_coord[1]), route_pts)
        snap_dist = point_to_route_distance_m(
            float(snapped_coord[0]), float(snapped_coord[1]), route_pts
        )
        dist_m = round(min(raw_dist, snap_dist), 2)
        spatial_hit = dist_m <= impact_threshold_m
    else:
        dist_m = 0.0
        spatial_hit = False

    snap_gap_m = haversine_m(
        float(raw_coord[0]),
        float(raw_coord[1]),
        float(snapped_coord[0]),
        float(snapped_coord[1]),
    )
    confidence_score, corroborating_signals = _score_citizen_report_confidence(
        site_id=site_id,
        channel=str(report_record.get("channel_source", "")),
        sanitized_report=str(report_record.get("sanitized_report", "")),
        hazard_type=str(report_record.get("hazard_type", "vehicle_obstruction")),
        media_ref=report_record.get("media_ref"),
        reporter_contact_redacted=bool(report_record.get("reporter_contact_redacted")),
        has_route_pts=bool(route_pts),
        dist_m=dist_m,
        impact_threshold_m=impact_threshold_m,
        snap_gap_m=snap_gap_m,
    )
    existing_signals = [
        str(sig)
        for sig in (report_record.get("corroborating_signals") or [])
        if str(sig).strip()
    ]
    blocked_tags = [sig for sig in existing_signals if sig.startswith("GUARDRAIL_BLOCKED:")]
    if blocked_tags:
        confidence_score = min(confidence_score, 0.25)
        corroborating_signals = [blocked_tags[0], *corroborating_signals]
        verified = False
    else:
        verified = confidence_score >= 0.75

    road_names: list[str] = []
    invalidated_edges_count = 0
    corridor_impacted = False

    if verified:
        inv_res = invalidate_edges_near(
            site_id=site_id,
            lng=float(raw_coord[0]),
            lat=float(raw_coord[1]),
            radius_m=radius_m,
        )
        corridor_impacted = (
            spatial_hit if route_pts else inv_res.invalidated_edges_count > 0
        )
        if corridor_impacted:
            invalidated_edges_count = inv_res.invalidated_edges_count
            for edge in inv_res.invalidated_edges:
                r_name = edge.road_name.strip()
                if r_name and r_name not in road_names:
                    road_names.append(r_name)
                if len(road_names) >= 4:
                    break
        status_label = (
            "CORRIDOR IMPACTED"
            if corridor_impacted
            else "MONITORED (NO CORRIDOR IMPACT)"
        )
    else:
        status_label = "UNVERIFIED_NOISE"

    finalized = dict(report_record)
    finalized["corridor_impacted"] = corridor_impacted
    finalized["distance_to_route_m"] = dist_m if math.isfinite(dist_m) else 9999.0
    finalized["invalidated_edges_count"] = invalidated_edges_count
    finalized["impacted_road_names"] = road_names
    finalized["verified"] = verified
    finalized["confidence_score"] = confidence_score
    finalized["corroborating_signals"] = corroborating_signals
    finalized["status_label"] = status_label

    latency_ms = _measured_latency_ms(t0)
    trace = _sanitized_trace(
        tool_name="validate_corridor_impact",
        args_summary=(
            f"site_id={site_id}, report_id={report_record.get('report_id', '')}, "
            f"radius_m={radius_m:.1f}, channel={report_record.get('channel_source', '')}"
        ),
        result_summary=(
            f"verified={verified}, confidence={confidence_score:.2f}, impacted={corridor_impacted}, "
            f"status={status_label}, dist_m={finalized['distance_to_route_m']:.1f}, "
            f"invalidated_edges={invalidated_edges_count}"
        ),
        latency_ms=latency_ms,
    )
    return finalized, trace


def _interpolate_route_coord(
    coords: Sequence[GeoJsonLngLat],
    target_fraction: float,
) -> GeoJsonLngLat:
    """Sample a GeoJSON [lng, lat] point along cumulative polyline arc length."""
    if not coords:
        return (0.0, 0.0)
    if len(coords) == 1:
        return (round(float(coords[0][0]), 6), round(float(coords[0][1]), 6))

    cum_dists = [0.0]
    for idx in range(len(coords) - 1):
        seg = haversine_m(
            coords[idx][0], coords[idx][1], coords[idx + 1][0], coords[idx + 1][1]
        )
        cum_dists.append(cum_dists[-1] + seg)
    total_m = cum_dists[-1]
    if total_m <= 1e-6:
        mid = coords[min(len(coords) - 1, max(0, int(len(coords) * target_fraction)))]
        return (round(float(mid[0]), 6), round(float(mid[1]), 6))

    target_m = max(0.0, min(total_m, total_m * target_fraction))
    for idx in range(len(cum_dists) - 1):
        if cum_dists[idx] <= target_m <= cum_dists[idx + 1]:
            span = cum_dists[idx + 1] - cum_dists[idx]
            local_t = (target_m - cum_dists[idx]) / span if span > 1e-6 else 0.0
            lng = coords[idx][0] + (coords[idx + 1][0] - coords[idx][0]) * local_t
            lat = coords[idx][1] + (coords[idx + 1][1] - coords[idx][1]) * local_t
            return (round(float(lng), 6), round(float(lat), 6))

    last = coords[-1]
    return (round(float(last[0]), 6), round(float(last[1]), 6))


def run_compute_route_lac_sectors(
    *,
    site_id: str,
    route_coords: Sequence[GeoJsonLngLat],
) -> tuple[list[dict[str, Any]], ToolTraceRecord]:
    """Partition solved route geometry into 2-4 Telecom LAC sectors + junction checkpoints."""
    t0 = time.perf_counter()
    get_site_telemetry_profile(site_id)
    lac_cfg = SITE_LAC_PROFILES.get(site_id, SITE_LAC_PROFILES["dubai-metro-blue"])
    coords = list(route_coords)

    total_m = 0.0
    for idx in range(len(coords) - 1):
        total_m += haversine_m(
            coords[idx][0], coords[idx][1], coords[idx + 1][0], coords[idx + 1][1]
        )
    total_km = total_m / 1000.0
    sector_count = 4 if total_km > 8.0 else (3 if total_km > 3.5 else 2)

    sectors: list[dict[str, Any]] = []
    names = list(lac_cfg["sector_names"])
    base_radius = float(lac_cfg["radius_m"])
    for idx in range(sector_count):
        frac_center = (idx + 0.5) / sector_count
        frac_junction = min(0.95, (idx + 0.72) / sector_count)
        center_coord = _interpolate_route_coord(coords, frac_center)
        junction_coord = _interpolate_route_coord(coords, frac_junction)
        sec_num = idx + 1
        sectors.append(
            {
                "sector_id": f"SEC-{sec_num}",
                "lac_code": f"{lac_cfg['lac_prefix']}-{sec_num:02d}",
                "cell_id": f"{lac_cfg['cell_prefix']}-{100 + sec_num}",
                "sector_name": names[idx] if idx < len(names) else f"Corridor Sector {sec_num}",
                "center_coord": center_coord,
                "radius_m": round(base_radius, 1),
                "junction_coord": junction_coord,
            }
        )

    latency_ms = _measured_latency_ms(t0)
    trace = _sanitized_trace(
        tool_name="compute_route_lac_sectors",
        args_summary=f"site_id={site_id}, vertices={len(coords)}, length_km={total_km:.2f}",
        result_summary=(
            f"sectors={len(sectors)}: " + ", ".join(s["lac_code"] for s in sectors)
        ),
        latency_ms=latency_ms,
    )
    return sectors, trace


def run_dispatch_corridor_clearance(
    *,
    site_id: str,
    responder_unit: str,
    route_id: str,
    lac_sectors: Sequence[dict[str, Any]],
    route_distance_km: float | None = None,
) -> tuple[dict[str, Any], ToolTraceRecord]:
    """Generate jurisdiction-authentic LAC, RTA EC3 / SACHET / TETRA clearance broadcasts."""
    t0 = time.perf_counter()
    profile = get_site_telemetry_profile(site_id)
    sectors = [dict(s) for s in lac_sectors]
    lac_list = ", ".join(str(s["lac_code"]) for s in sectors) or "LAC-LOCAL-01"
    sector_count = max(1, len(sectors))
    clean_unit = sanitize_text(responder_unit).text or profile.backup_unit_label
    effective_km = (
        float(route_distance_km)
        if route_distance_km is not None and route_distance_km > 0.0
        else max(2.2, sector_count * 2.4)
    )

    clearance_id = f"CLR-{uuid4().hex[:6].upper()}"
    dms_gantries_updated = max(2, sector_count + 1)

    if site_id == "dubai-metro-blue":
        signals_preempted = max(
            sector_count * 3,
            min(28, int(round(effective_km * 2.1)) + sector_count),
        )
        v2x_buffer_radius_m = 500
        escort_dispatch_ref = f"ESC-DXB-{clearance_id[-4:]}"
        agencies_notified = [
            "RTA_EC3",
            "DUBAI_POLICE_TRAFFIC",
            "DUBAI_CIVIL_DEFENCE",
            "DCAS",
        ]
        channels = [
            {
                "channel_id": "RTA_EC3_ITS",
                "agency": "Traffic Light Green Wave (RTA)",
                "protocol": "RTA ITS / EC3 SCATS Emergency Preemption (EVP)",
                "target_scope": f"{signals_preempted} signalized junctions across {sector_count} zone(s)",
                "message": f"Locked iTraffic Green-Wave EVP ahead of {clean_unit}.",
                "status": "ACTIVE",
            },
            {
                "channel_id": "TELECOM_LAC",
                "agency": f"Mobile Driver Alerts (Zone {lac_list})",
                "protocol": "Telecom LAC Motorist Priority (UAE Federal Decree-Law No. 14/2024)",
                "target_scope": f"{sector_count} mobile alert zone(s) ({lac_list})",
                "message": (
                    f"GIVE WAY — Emergency Unit {clean_unit} inbound on {route_id}. Clear left lane."
                ),
                "status": "DISPATCHED",
            },
            {
                "channel_id": "RTA_VMS_DMS",
                "agency": "Highway Display Signs & In-Car Alerts (RTA V2X/DMS)",
                "protocol": "V2X 500m Buffer + Dynamic Overhead VMS/DMS Gantries",
                "target_scope": f"{dms_gantries_updated} overhead highway signs (Festival City / E44)",
                "message": "EMERGENCY VEHICLE APPROACHING — CLEAR PRIORITY LANE.",
                "status": "DISPATCHED",
            },
            {
                "channel_id": "DUBAI_POLICE_DCAS",
                "agency": "Police Traffic Escort & Emergency Radio (Dubai Police / DCAS)",
                "protocol": f"Advance Motorcade Escort ({escort_dispatch_ref}) + In-Car FM Alert",
                "target_scope": "Ras Al Khor & Creek corridor receivers",
                "message": f"Yield right-of-way for DCD/RTA rescue transit ({clean_unit}).",
                "status": "DISPATCHED",
            },
        ]
    elif site_id == "flood-response":
        signals_preempted = max(sector_count, int(round(effective_km * 0.9)) + 1)
        v2x_buffer_radius_m = 750
        escort_dispatch_ref = f"ESC-SKM-{clearance_id[-4:]}"
        agencies_notified = [
            "NDMA_SACHET",
            "ERSS_DIAL_112",
            "SIKKIM_TRAFFIC_POLICE",
            "DDMA",
        ]
        channels = [
            {
                "channel_id": "NDMA_SACHET_LAC",
                "agency": "Regional Emergency Mobile Alert (NDMA SACHET)",
                "protocol": "Common Alerting Protocol Telecom LAC Broadcast",
                "target_scope": f"{sector_count} valley zone(s) ({lac_list})",
                "message": (
                    f"GLACIAL SURGE EVACUATION — Keep Chungthang corridor clear for {clean_unit}."
                ),
                "status": "DISPATCHED",
            },
            {
                "channel_id": "ERSS_DIAL_112",
                "agency": "Highway Police Clearance (Dial-112)",
                "protocol": f"Sikkim Traffic Police Escort ({escort_dispatch_ref})",
                "target_scope": f"{signals_preempted} valley control checkpoint(s)",
                "message": f"Hold opposing hillside civilian traffic ahead of {clean_unit}.",
                "status": "ACTIVE",
            },
            {
                "channel_id": "DDMA_VALLEY_PA",
                "agency": "Valley Siren & Public Address Alert (DDMA)",
                "protocol": "District Disaster Public Warning",
                "target_scope": f"{dms_gantries_updated} Chungthang staging & spillway signs",
                "message": "High-ground clearance siren & bank evacuation warning active.",
                "status": "DISPATCHED",
            },
        ]
    else:
        signals_preempted = max(sector_count, int(round(effective_km * 1.1)) + 1)
        v2x_buffer_radius_m = 450
        escort_dispatch_ref = f"ESC-BLR-{clearance_id[-4:]}"
        agencies_notified = [
            "DGMS_CONTROL",
            "MINE_VHF_TETRA",
            "BALLARI_POLICE",
        ]
        channels = [
            {
                "channel_id": "MINE_VHF_TETRA",
                "agency": "Mine Pit Radio Haulage Halt (VHF/TETRA)",
                "protocol": "Pit Radio Emergency Halt Order",
                "target_scope": f"{signals_preempted} haulage ramp checkpoint(s)",
                "message": (
                    f"ALL HAUL TRUCKS HALT & PULL CLEAR — Right-of-way granted to {clean_unit}."
                ),
                "status": "ACTIVE",
            },
            {
                "channel_id": "DGMS_MINE_CONTROL",
                "agency": "Mine Safety Siren & Dispatch Control (DGMS)",
                "protocol": "Statutory Metalliferous Emergency Code",
                "target_scope": f"{dms_gantries_updated} pit dispatch signboards & Sector S4 bench",
                "message": "Emergency siren active; lock heavy blasting & grade access.",
                "status": "DISPATCHED",
            },
            {
                "channel_id": "BALLARI_POLICE_LAC",
                "agency": "Public Approach Road Driver Alerts (Ballari Police / LAC)",
                "protocol": f"Approach Road Escort ({escort_dispatch_ref}) + Cell Alert",
                "target_scope": f"{sector_count} alert zone(s) ({lac_list})",
                "message": f"Clear Sandur public approach corridor for {clean_unit}.",
                "status": "DISPATCHED",
            },
        ]

    estimated_time_saved_s = round(
        signals_preempted * (14.5 if site_id == "dubai-metro-blue" else 11.0)
        + dms_gantries_updated * 8.0,
        1,
    )
    summary = (
        f"[{profile.authority}] Propagated {len(channels)} clearance channel(s) across "
        f"{len(sectors)} Telecom LAC sector(s) ({lac_list}), preempted {signals_preempted} signals & "
        f"{dms_gantries_updated} DMS boards (~{estimated_time_saved_s:.0f}s saved) for {clean_unit}."
    )
    record: dict[str, Any] = {
        "clearance_id": clearance_id,
        "site_id": site_id,
        "authority": profile.authority,
        "responder_unit": clean_unit,
        "route_id": route_id,
        "lac_sectors": sectors,
        "clearance_channels": channels,
        "signal_preemptions_count": signals_preempted,
        "signals_preempted": signals_preempted,
        "dms_gantries_updated": dms_gantries_updated,
        "estimated_time_saved_s": estimated_time_saved_s,
        "v2x_buffer_radius_m": v2x_buffer_radius_m,
        "escort_dispatch_ref": escort_dispatch_ref,
        "agencies_notified": agencies_notified,
        "summary": summary,
        "dispatched_at": datetime.now(timezone.utc).isoformat(),
    }

    latency_ms = _measured_latency_ms(t0)
    trace = _sanitized_trace(
        tool_name="dispatch_corridor_clearance",
        args_summary=(
            f"site_id={site_id}, responder={clean_unit}, sectors={len(sectors)}, route_id={route_id}"
        ),
        result_summary=(
            f"clearance_id={clearance_id}, signals={signals_preempted}, dms={dms_gantries_updated}, "
            f"saved_s={estimated_time_saved_s:.1f}, escort={escort_dispatch_ref}"
        ),
        latency_ms=latency_ms,
    )
    return record, trace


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


@tool("ingest_citizen_report")
def ingest_citizen_report(
    site_id: str,
    lng: float,
    lat: float,
    sanitized_report: str,
    channel_source: str | None = None,
    radius_m: float = 100.0,
) -> dict[str, Any]:
    """Snap a PII-sanitized citizen/operator road obstruction report to the road graph."""
    record, _trace = run_ingest_citizen_report(
        site_id=site_id,
        coord=(lng, lat),
        sanitized_report=sanitized_report,
        channel_source=channel_source,
        radius_m=radius_m,
    )
    return record


@tool("validate_corridor_impact")
def validate_corridor_impact(
    site_id: str,
    report_record: dict[str, Any],
    active_route_coords: list[GeoJsonLngLat] | None = None,
) -> dict[str, Any]:
    """Check distance of snapped citizen report to active route and invalidate impacted edges."""
    validated, _trace = run_validate_corridor_impact(
        site_id=site_id,
        report_record=report_record,
        active_route_coords=active_route_coords,
    )
    return validated


@tool("compute_route_lac_sectors")
def compute_route_lac_sectors(
    site_id: str,
    route_coords: list[GeoJsonLngLat],
) -> list[dict[str, Any]]:
    """Compute sequential Telecom LAC sectors and signal checkpoints along approved route."""
    sectors, _trace = run_compute_route_lac_sectors(
        site_id=site_id,
        route_coords=route_coords,
    )
    return sectors


@tool("dispatch_corridor_clearance")
def dispatch_corridor_clearance(
    site_id: str,
    responder_unit: str,
    route_id: str,
    lac_sectors: list[dict[str, Any]],
) -> dict[str, Any]:
    """Dispatch jurisdiction-specific LAC, ITS/SACHET/TETRA priority corridor clearance."""
    clearance, _trace = run_dispatch_corridor_clearance(
        site_id=site_id,
        responder_unit=responder_unit,
        route_id=route_id,
        lac_sectors=lac_sectors,
    )
    return clearance


ALL_AGENT_TOOLS = [
    query_exposed_personnel,
    query_available_fleet,
    ingest_citizen_report,
    validate_corridor_impact,
    invalidate_edges_near_tool,
    compute_route_tool,
    compute_route_lac_sectors,
    dispatch_corridor_clearance,
]
