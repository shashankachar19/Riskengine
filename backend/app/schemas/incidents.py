"""Pydantic v2 request and response schemas for incident orchestration API."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from backend.app.agents.graph import IncidentStatus
from backend.app.schemas.protocol import (
    GeoJsonLngLat,
    HitlDecisionType,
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
    """Request payload to trigger the 5-agent workflow up to HITL-409."""

    model_config = ConfigDict(extra="forbid")

    sensor_reading: SensorBreachInput | None = None
    blocked_points: list[BlockedPointRequest] | None = None


class HitlDecisionRequest(BaseModel):
    """Commander approve or reject-and-replan resume request payload."""

    model_config = ConfigDict(extra="forbid")

    decision: HitlDecisionType
    commander_note: str = ""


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


class IncidentStateResponse(BaseModel):
    """Full snapshot of an orchestrated RiskEngine incident thread."""

    model_config = ConfigDict(extra="forbid")

    incident_id: str = Field(..., min_length=1)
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
    tool_traces: list[ToolTraceResponse] = Field(default_factory=list)
    events: list[dict[str, Any]] = Field(default_factory=list)
    audit_id: str | None = None
    resolution: dict[str, Any] | None = None
