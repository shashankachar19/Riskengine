"""Pydantic v2 request and response schemas for incident orchestration API."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from backend.app.agents.graph import IncidentStatus
from backend.app.schemas.protocol import (
    AddedResourceSpec,
    CitizenHazardType,
    CitizenReportRecord,
    CitizenSourceMode,
    ContingencyType,
    CorridorClearanceRecord,
    FleetUnitState,
    GeoJsonLngLat,
    HitlDecisionType,
    OperationalTimelineEntry,
    RouteMode,
)
from backend.app.schemas.routing import BlockedPointRequest


class CreateIncidentRequest(BaseModel):
    """Request payload to initialize an operational crisis session."""

    model_config = ConfigDict(extra="forbid")

    site_id: str = Field(..., min_length=1)
    incident_id: str | None = Field(default=None, min_length=1)
    origin: GeoJsonLngLat | None = None
    destination: GeoJsonLngLat | None = None


class SensorBreachInput(BaseModel):
    """Optional override for incoming sensor threshold anomaly parameters."""

    model_config = ConfigDict(extra="forbid")

    sensor_id: str | None = Field(default=None, min_length=1)
    metric_name: str | None = Field(default=None, min_length=1)
    reading_value: float | None = None
    unit: str | None = Field(default=None, min_length=1)
    sector_id: str | None = Field(default=None, min_length=1)


class TriggerIncidentRequest(BaseModel):
    """Request payload to trigger the 7-agent workflow up to HITL-409."""

    model_config = ConfigDict(extra="forbid")

    sensor_reading: SensorBreachInput | None = None
    blocked_points: list[BlockedPointRequest] | None = None


class TelemetryIngestionRequest(BaseModel):
    """Live telemetry reading submitted for threshold monitoring and DB audit."""

    model_config = ConfigDict(extra="forbid")

    sensor_id: str = Field(..., min_length=1)
    metric_name: str = Field(..., min_length=1)
    reading_value: float
    unit: str = Field(..., min_length=1)
    sector_id: str = Field(default="S4", min_length=1)
    metadata: dict[str, Any] = Field(default_factory=dict)


class InjectBlockageRequest(BaseModel):
    """Arbitrary map click-to-block hazard exclusion point in GeoJSON [lng, lat]."""

    model_config = ConfigDict(extra="forbid")

    lng: float = Field(..., ge=-180.0, le=180.0)
    lat: float = Field(..., ge=-90.0, le=90.0)
    radius_m: float = Field(default=100.0, gt=0.0, le=5000.0)
    label: str = Field(default="Live Map Hazard Blockage", min_length=1)
    blocked_points: list[BlockedPointRequest] | None = None


class HitlDecisionRequest(BaseModel):
    """Commander approve or reject-and-replan resume request payload."""

    model_config = ConfigDict(extra="forbid")

    decision: HitlDecisionType
    commander_note: str = ""


class CitizenReportRequest(BaseModel):
    """Citizen or operator road-obstruction field report in GeoJSON [lng, lat]."""

    model_config = ConfigDict(extra="forbid")

    coord: GeoJsonLngLat
    report_text: str = Field(..., min_length=1, max_length=800)
    channel_source: str | None = Field(default=None, max_length=120)
    reporter_contact: str | None = Field(default=None, max_length=160)
    radius_m: float = Field(default=100.0, gt=0.0, le=5000.0)
    source_mode: CitizenSourceMode = "manual"
    hazard_type: CitizenHazardType = "vehicle_obstruction"
    media_ref: str | None = Field(default=None, max_length=200)


class ToolTraceResponse(BaseModel):
    """Serialized deterministic tool invocation metrics."""

    model_config = ConfigDict(extra="forbid")

    tool_name: str = Field(..., min_length=1)
    args_summary: str
    result_summary: str
    latency_ms: float = Field(..., ge=0.0)


class RoutePayloadResponse(BaseModel):
    """Computed primary or alternate rescue route payload."""

    model_config = ConfigDict(extra="forbid")

    site_id: str = Field(..., min_length=1)
    route_id: str = Field(..., min_length=1)
    route_label: str = Field(..., min_length=1)
    coordinates: list[GeoJsonLngLat] = Field(..., min_length=1)
    distance_km: float = Field(..., ge=0.0)
    eta_seconds: float = Field(..., ge=0.0)
    mode: RouteMode
    blocked_edges_count: int = Field(..., ge=0)
    ground_reachable: bool
    contingency_type: ContingencyType = "none"


class IncidentStateResponse(BaseModel):
    """Full snapshot of an orchestrated RiskEngine incident thread."""

    model_config = ConfigDict(extra="forbid")

    incident_id: str = Field(..., min_length=1)
    tenant_id: str = Field(default="tenant-default", min_length=1)
    site_id: str = Field(..., min_length=1)
    status: IncidentStatus
    origin: GeoJsonLngLat
    destination: GeoJsonLngLat
    primary_route: RoutePayloadResponse | None = None
    alternate_route: RoutePayloadResponse | None = None
    proposal: dict[str, Any] | None = None
    commander_note: str = ""
    replan_count: int = Field(default=0, ge=0)
    exposed_crew_count: int = Field(default=0, ge=0)
    pii_redactions_count: int = Field(default=0, ge=0)
    tool_traces: list[ToolTraceResponse] = Field(default_factory=list)
    events: list[dict[str, Any]] = Field(default_factory=list)
    fleet_manifest: list[FleetUnitState] = Field(default_factory=list)
    added_resources: list[AddedResourceSpec] = Field(default_factory=list)
    excluded_units: list[str] = Field(default_factory=list)
    avoided_corridors: list[str] = Field(default_factory=list)
    operational_timeline: list[OperationalTimelineEntry] = Field(default_factory=list)
    citizen_reports: list[CitizenReportRecord] = Field(default_factory=list)
    corridor_clearance: CorridorClearanceRecord | None = None
    audit_id: str | None = None
    resolution: dict[str, Any] | None = None


class AuditIncidentSummary(BaseModel):
    """Persisted top-level incident metrics returned by GET /audit."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1)
    tenant_id: str = Field(..., min_length=1)
    site_id: str = Field(..., min_length=1)
    status: str = Field(..., min_length=1)
    origin: GeoJsonLngLat | None = None
    destination: GeoJsonLngLat | None = None
    primary_route: dict[str, Any] | None = None
    alternate_route: dict[str, Any] | None = None
    proposal: dict[str, Any] | None = None
    commander_note: str = ""
    replan_count: int = Field(..., ge=0)
    exposed_crew_count: int = Field(..., ge=0)
    response_time_s: float | None = None
    replan_latency_s: float | None = None
    pii_redactions_count: int = Field(..., ge=0)
    audit_id: str | None = None
    created_at: str | None = None
    resolved_at: str | None = None


class AuditTelemetryEntry(BaseModel):
    """Persisted telemetry reading row returned inside AuditReportResponse."""

    model_config = ConfigDict(extra="forbid")

    id: int
    sensor_id: str
    metric_name: str
    value: float
    unit: str
    threshold: float
    breached: bool
    recorded_at: str | None = None


class AuditToolTraceEntry(BaseModel):
    """Persisted agent tool call row returned inside AuditReportResponse."""

    model_config = ConfigDict(extra="forbid")

    id: int
    agent_name: str
    tool_name: str
    args_summary: str
    result_summary: str
    latency_ms: float
    created_at: str | None = None


class AuditHitlDecisionEntry(BaseModel):
    """Persisted human decision row returned inside AuditReportResponse."""

    model_config = ConfigDict(extra="forbid")

    id: int
    commander_id: str
    decision: str
    commander_note: str
    decided_at: str | None = None


class AuditReportResponse(BaseModel):
    """Database-backed compliance audit report returned by GET /audit."""

    model_config = ConfigDict(extra="forbid")

    incident: AuditIncidentSummary
    telemetry_events: list[AuditTelemetryEntry]
    agent_tool_traces: list[AuditToolTraceEntry]
    hitl_decisions: list[AuditHitlDecisionEntry]
    pii_redactions_count: int = Field(..., ge=0)
    compliance_authority: str = Field(..., min_length=1)
    fleet_manifest: list[FleetUnitState] = Field(default_factory=list)
    added_resources: list[AddedResourceSpec] = Field(default_factory=list)
    excluded_units: list[str] = Field(default_factory=list)
    avoided_corridors: list[str] = Field(default_factory=list)
    operational_timeline: list[OperationalTimelineEntry] = Field(default_factory=list)
    citizen_reports: list[CitizenReportRecord] = Field(default_factory=list)
    corridor_clearance: CorridorClearanceRecord | None = None
