"""Pydantic v2 schemas matching src/types/protocol.ts and shared/protocol.md."""

from __future__ import annotations

from datetime import datetime, timezone
import math
from typing import Annotated, Literal, Union
from uuid import uuid4

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    TypeAdapter,
)

LlmProvider = Literal["ollama", "cloud", "mock"]
AgentName = Literal[
    "Perception",
    "RiskAnalyst",
    "RouteNavigator",
    "FleetDispatcher",
    "AuditSafety",
]
TelemetrySeverity = Literal["elevated", "critical", "extreme"]
RouteMode = Literal["ground", "aerial"]
ContingencyType = Literal["none", "aerial_fallback", "staging_extraction"]
HitlDecisionType = Literal["approve", "reject_replan"]
HealthStatus = Literal["ok", "degraded"]
RiskEngineEventType = Literal[
    "SESSION_READY",
    "TELEMETRY_BREACH",
    "AGENT_THOUGHT",
    "TOOL_CALL",
    "ROUTE_COMPUTED",
    "HITL_REQUIRED",
    "HITL_DECISION",
    "DISPATCH_CONFIRMED",
    "INCIDENT_RESOLVED",
    "ERROR",
]


def _validate_lng_lat(coord: tuple[float, float]) -> tuple[float, float]:
    """Validate GeoJSON [lng, lat] bounds per RFC 7946.

    Note: Frontend Leaflet L.polyline adapters in Module 4 swap [lng, lat]
    to [lat, lng] before rendering.
    """
    lng, lat = coord
    if not (math.isfinite(lng) and math.isfinite(lat)):
        raise ValueError("GeoJSON coordinates must be finite numbers.")
    if not (-180.0 <= lng <= 180.0):
        raise ValueError(f"Longitude {lng} out of [-180, 180] bounds.")
    if not (-90.0 <= lat <= 90.0):
        raise ValueError(f"Latitude {lat} out of [-90, 90] bounds.")
    return (lng, lat)


GeoJsonLngLat = Annotated[
    tuple[float, float],
    AfterValidator(_validate_lng_lat),
    Field(
        description=(
            "GeoJSON coordinate pair strictly ordered as [lng, lat]. "
            "Frontend Leaflet adapters swap to [lat, lng] at render time."
        )
    ),
]


def _default_timestamp() -> datetime:
    """Return current UTC timestamp."""
    return datetime.now(timezone.utc)


def _default_event_id() -> str:
    """Return a unique UUIDv4 event identifier string."""
    return str(uuid4())


class BaseProtocolEvent(BaseModel):
    """Shared envelope fields inherited by all WebSocket protocol events."""

    model_config = ConfigDict(extra="forbid")

    event_id: str = Field(default_factory=_default_event_id, min_length=1)
    incident_id: str = Field(..., min_length=1)
    timestamp: datetime = Field(default_factory=_default_timestamp)


class SessionReadyEvent(BaseProtocolEvent):
    """Server handshake emitted immediately after WebSocket connect."""

    type: Literal["SESSION_READY"] = "SESSION_READY"
    scenario_id: str = Field(..., min_length=1)
    protocol_version: str = Field(default="1.0.0", min_length=1)
    llm_provider: LlmProvider
    message: str = Field(..., min_length=1)


class TelemetryBreachEvent(BaseProtocolEvent):
    """Anonymized telemetry threshold exceedance payload (zero raw PII)."""

    type: Literal["TELEMETRY_BREACH"] = "TELEMETRY_BREACH"
    sensor_id: str = Field(..., min_length=1)
    metric_name: str = Field(..., min_length=1)
    reading_value: float
    unit: str = Field(..., min_length=1)
    threshold_value: float
    severity: TelemetrySeverity
    sector_id: str = Field(..., min_length=1)
    exposed_workers_count: int = Field(..., ge=0)


class AgentThoughtEvent(BaseProtocolEvent):
    """Reasoning trace update emitted by one of the 5 named RiskEngine agents."""

    type: Literal["AGENT_THOUGHT"] = "AGENT_THOUGHT"
    agent_name: AgentName
    step: str = Field(..., min_length=1)
    summary: str = Field(..., min_length=1)


class ToolCallEvent(BaseProtocolEvent):
    """Structured tool invocation and latency trace executed by an agent."""

    type: Literal["TOOL_CALL"] = "TOOL_CALL"
    agent_name: AgentName
    tool_name: str = Field(..., min_length=1)
    args_summary: str
    result_summary: str
    latency_ms: float = Field(..., ge=0.0)


class RouteComputedEvent(BaseProtocolEvent):
    """Dynamic route output encoded in GeoJSON [lng, lat] order."""

    type: Literal["ROUTE_COMPUTED"] = "ROUTE_COMPUTED"
    route_id: str = Field(..., min_length=1)
    route_label: str = Field(..., min_length=1)
    coordinates: list[GeoJsonLngLat] = Field(..., min_length=1)
    distance_km: float = Field(..., ge=0.0)
    eta_seconds: float = Field(..., ge=0.0)
    mode: RouteMode
    blocked_edges_count: int = Field(..., ge=0)
    contingency_type: ContingencyType = "none"


class PrimaryVsAlternateDelta(BaseModel):
    """Quantitative delta between severed primary route and proposed bypass."""

    model_config = ConfigDict(extra="forbid")

    primary_status: str = Field(..., min_length=1)
    alternate_route_label: str = Field(..., min_length=1)
    distance_delta_km: float
    eta_delta_seconds: float
    safety_notes: str = Field(..., min_length=1)
    contingency_type: ContingencyType = "none"
    responder_unit_label: str | None = None


class HitlRequiredEvent(BaseProtocolEvent):
    """Server-side HITL-409 interrupt payload requiring Commander sign-off."""

    type: Literal["HITL_REQUIRED"] = "HITL_REQUIRED"
    protocol_code: Literal["HITL-409"] = "HITL-409"
    proposal_summary: str = Field(..., min_length=1)
    primary_vs_alternate_delta: PrimaryVsAlternateDelta


class HitlDecisionEvent(BaseProtocolEvent):
    """Commander approve or reject-and-replan decision payload."""

    type: Literal["HITL_DECISION"] = "HITL_DECISION"
    decision: HitlDecisionType
    commander_note: str


class DispatchConfirmedEvent(BaseProtocolEvent):
    """Responder unit dispatch confirmation after HITL-409 approval."""

    type: Literal["DISPATCH_CONFIRMED"] = "DISPATCH_CONFIRMED"
    unit_id: str = Field(..., min_length=1)
    unit_label: str = Field(..., min_length=1)
    route_id: str = Field(..., min_length=1)
    authorized_by: str = Field(..., min_length=1)


class IncidentResolvedEvent(BaseProtocolEvent):
    """Final closure event carrying server-measured response & audit metrics."""

    type: Literal["INCIDENT_RESOLVED"] = "INCIDENT_RESOLVED"
    response_time_s: float = Field(..., ge=0.0)
    replan_latency_s: float = Field(..., ge=0.0)
    tool_calls_count: int = Field(..., ge=0)
    audit_id: str = Field(..., min_length=1)
    workers_accounted: int = Field(..., ge=0)
    casualties: int = Field(..., ge=0)


class ProtocolErrorEvent(BaseProtocolEvent):
    """Recoverable or fatal structured error event returned over WebSocket."""

    type: Literal["ERROR"] = "ERROR"
    code: str = Field(..., min_length=1)
    message: str = Field(..., min_length=1)
    recoverable: bool = True
    details: str | None = None


RiskEngineEvent = Annotated[
    Union[
        SessionReadyEvent,
        TelemetryBreachEvent,
        AgentThoughtEvent,
        ToolCallEvent,
        RouteComputedEvent,
        HitlRequiredEvent,
        HitlDecisionEvent,
        DispatchConfirmedEvent,
        IncidentResolvedEvent,
        ProtocolErrorEvent,
    ],
    Field(discriminator="type"),
]

RISK_ENGINE_EVENT_ADAPTER: TypeAdapter[RiskEngineEvent] = TypeAdapter(
    RiskEngineEvent
)


class HealthResponse(BaseModel):
    """Response schema for GET /api/health."""

    model_config = ConfigDict(extra="forbid")

    status: HealthStatus = "ok"
    version: str = Field(..., min_length=1)
    llm_provider: LlmProvider
