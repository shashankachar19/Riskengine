"""In-memory WebSocket connection manager and LangGraph incident orchestrator."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

from fastapi import WebSocket
from langgraph.types import Command

from backend.app.agents.graph import (
    IncidentStatus,
    build_incident_graph,
    build_initial_incident_state,
    get_checkpointer,
    reset_checkpointer,
)
from backend.app.agents.tools import get_site_telemetry_profile, run_compute_route
from backend.app.routing.sites import SITE_CONFIGS
from backend.app.routing.solver import UnknownSiteError
from backend.app.schemas.incidents import (
    CreateIncidentRequest,
    IncidentStateResponse,
    RoutePayloadResponse,
    ToolTraceResponse,
    TriggerIncidentRequest,
)
from backend.app.schemas.protocol import (
    GeoJsonLngLat,
    HitlDecisionType,
    HitlRequiredEvent,
    PrimaryVsAlternateDelta,
    RISK_ENGINE_EVENT_ADAPTER,
)


class IncidentNotFoundError(KeyError):
    """Raised when an incident_id does not exist in active orchestrator state."""


class IncidentConflictError(RuntimeError):
    """Raised when an operation violates current incident lifecycle state."""


class ConnectionManager:
    """Manages active WebSocket clients grouped by incident_id."""

    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = {}

    async def connect(self, incident_id: str, websocket: WebSocket) -> None:
        """Accept a WebSocket connection and subscribe it to incident_id."""
        await websocket.accept()
        self._connections.setdefault(incident_id, set()).add(websocket)

    def disconnect(self, incident_id: str, websocket: WebSocket) -> None:
        """Unsubscribe a disconnected WebSocket client cleanly."""
        sockets = self._connections.get(incident_id)
        if not sockets:
            return
        sockets.discard(websocket)
        if not sockets:
            self._connections.pop(incident_id, None)

    async def broadcast(
        self,
        incident_id: str,
        event_payload: dict[str, Any],
    ) -> None:
        """Validate and send a protocol JSON frame to all subscribers."""
        validated = RISK_ENGINE_EVENT_ADAPTER.validate_python(event_payload)
        frame = validated.model_dump(mode="json")

        sockets = list(self._connections.get(incident_id, ()))
        for socket in sockets:
            try:
                await socket.send_json(frame)
            except Exception:
                self.disconnect(incident_id, socket)

    def clear(self) -> None:
        """Remove all tracked sockets during test resets."""
        self._connections.clear()


@dataclass
class IncidentRecord:
    """Mutable session container tracked per incident thread."""

    incident_id: str
    site_id: str
    origin: GeoJsonLngLat
    destination: GeoJsonLngLat
    status: IncidentStatus = "OPERATIONAL"
    primary_route: dict[str, Any] | None = None
    alternate_route: dict[str, Any] | None = None
    proposal: dict[str, Any] | None = None
    commander_note: str = ""
    replan_count: int = 0
    exposed_crew_count: int = 0
    tool_traces: list[dict[str, Any]] = field(default_factory=list)
    events: list[dict[str, Any]] = field(default_factory=list)
    audit_id: str | None = None
    resolution: dict[str, Any] | None = None
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


class IncidentOrchestrator:
    """Coordinates REST/WS triggers, LangGraph streams, and HITL resumption."""

    def __init__(self) -> None:
        self.ws_manager = ConnectionManager()
        self._incidents: dict[str, IncidentRecord] = {}
        self._graph = build_incident_graph(checkpointer=get_checkpointer())

    def reset(self) -> None:
        """Reset active incidents, WebSocket registry, and InMemorySaver."""
        self._incidents.clear()
        self.ws_manager.clear()
        reset_checkpointer()
        self._graph = build_incident_graph(checkpointer=get_checkpointer())

    def has_incident(self, incident_id: str) -> bool:
        """Return True if incident_id has been initialized."""
        return incident_id in self._incidents

    def get_site_id(self, incident_id: str) -> str | None:
        """Return configured site_id for an incident if present."""
        record = self._incidents.get(incident_id)
        return record.site_id if record is not None else None

    def _require_record(self, incident_id: str) -> IncidentRecord:
        record = self._incidents.get(incident_id)
        if record is None:
            raise IncidentNotFoundError(
                f"Unknown incident_id '{incident_id}'."
            )
        return record

    def _to_response(self, record: IncidentRecord) -> IncidentStateResponse:
        primary = (
            RoutePayloadResponse.model_validate(record.primary_route)
            if record.primary_route is not None
            else None
        )
        alternate = (
            RoutePayloadResponse.model_validate(record.alternate_route)
            if record.alternate_route is not None
            else None
        )
        traces = [
            ToolTraceResponse.model_validate(item)
            for item in record.tool_traces
        ]
        return IncidentStateResponse(
            incident_id=record.incident_id,
            site_id=record.site_id,
            status=record.status,
            origin=record.origin,
            destination=record.destination,
            primary_route=primary,
            alternate_route=alternate,
            proposal=record.proposal,
            commander_note=record.commander_note,
            replan_count=record.replan_count,
            exposed_crew_count=record.exposed_crew_count,
            tool_traces=traces,
            events=list(record.events),
            audit_id=record.audit_id,
            resolution=record.resolution,
        )

    async def create_incident(
        self,
        payload: CreateIncidentRequest,
    ) -> IncidentStateResponse:
        """Initialize incident state and compute baseline ground route."""
        site = SITE_CONFIGS.get(payload.site_id)
        if site is None:
            known = ", ".join(sorted(SITE_CONFIGS.keys()))
            raise UnknownSiteError(
                f"Unknown site_id '{payload.site_id}'. Configured sites: {known}."
            )

        profile = get_site_telemetry_profile(payload.site_id)
        incident_id = payload.incident_id or f"inc-{payload.site_id}-{uuid4().hex[:8]}"
        if incident_id in self._incidents:
            raise IncidentConflictError(
                f"Incident '{incident_id}' already exists."
            )

        origin = payload.origin or site.default_origin
        destination = payload.destination or site.default_destination
        primary_res, _trace = run_compute_route(
            site_id=payload.site_id,
            origin=origin,
            destination=destination,
            blocked_points=[],
            allow_aerial_fallback=True,
        )

        record = IncidentRecord(
            incident_id=incident_id,
            site_id=payload.site_id,
            origin=origin,
            destination=destination,
            status="OPERATIONAL",
            primary_route={
                "site_id": primary_res.site_id,
                "route_id": primary_res.route_id,
                "route_label": primary_res.route_label,
                "coordinates": [list(pt) for pt in primary_res.coordinates],
                "distance_km": primary_res.distance_km,
                "eta_seconds": primary_res.eta_seconds,
                "mode": primary_res.mode,
                "blocked_edges_count": primary_res.blocked_edges_count,
                "ground_reachable": primary_res.ground_reachable,
            },
            exposed_crew_count=profile.sector_crew[profile.default_sector],
        )
        self._incidents[incident_id] = record
        return self._to_response(record)

    def get_incident(self, incident_id: str) -> IncidentStateResponse:
        """Return current serialized snapshot for incident_id."""
        record = self._require_record(incident_id)
        return self._to_response(record)

    async def _run_graph_stream(
        self,
        record: IncidentRecord,
        graph_input: Any,
    ) -> IncidentStateResponse:
        """Execute graph stream, validate every emitted frame, and emit HITL-409 cleanly."""
        config = {"configurable": {"thread_id": record.incident_id}}
        saw_interrupt = False

        async for mode, chunk in self._graph.astream(
            graph_input,
            config=config,
            stream_mode=["updates", "custom"],
        ):
            if mode == "custom" and isinstance(chunk, dict):
                validated = RISK_ENGINE_EVENT_ADAPTER.validate_python(chunk)
                serialized = validated.model_dump(mode="json")
                record.events.append(serialized)
                await self.ws_manager.broadcast(record.incident_id, serialized)
            elif (
                mode == "updates"
                and isinstance(chunk, dict)
                and "__interrupt__" in chunk
            ):
                saw_interrupt = True

        snapshot = await self._graph.aget_state(config)
        values = dict(snapshot.values or {})
        pending_interrupts = tuple(getattr(snapshot, "interrupts", ()) or ())

        if saw_interrupt or pending_interrupts:
            interrupt_payload = (
                pending_interrupts[0].value
                if pending_interrupts
                else values.get("proposal") or {}
            )
            delta = PrimaryVsAlternateDelta.model_validate(
                interrupt_payload["primary_vs_alternate_delta"]
            )
            hitl_event = HitlRequiredEvent(
                incident_id=record.incident_id,
                protocol_code="HITL-409",
                proposal_summary=str(interrupt_payload["proposal_summary"]),
                primary_vs_alternate_delta=delta,
            )
            hitl_serialized = RISK_ENGINE_EVENT_ADAPTER.validate_python(
                hitl_event.model_dump(mode="json")
            ).model_dump(mode="json")
            record.events.append(hitl_serialized)
            await self.ws_manager.broadcast(record.incident_id, hitl_serialized)

        record.status = values.get("status", record.status)
        record.primary_route = values.get("primary_route", record.primary_route)
        record.alternate_route = values.get(
            "alternate_route", record.alternate_route
        )
        record.proposal = values.get("proposal", record.proposal)
        record.commander_note = str(
            values.get("commander_note", record.commander_note)
        )
        record.replan_count = int(values.get("replan_count", record.replan_count))
        record.exposed_crew_count = int(
            values.get("exposed_crew_count", record.exposed_crew_count)
        )
        record.tool_traces = list(values.get("tool_traces", record.tool_traces))
        record.audit_id = values.get("audit_id", record.audit_id)
        record.resolution = values.get("resolution", record.resolution)

        return self._to_response(record)

    async def trigger_incident(
        self,
        incident_id: str,
        payload: TriggerIncidentRequest,
    ) -> IncidentStateResponse:
        """Start the 5-agent workflow on incident_id up to HITL-409 pause."""
        record = self._require_record(incident_id)
        async with record.lock:
            if record.status != "OPERATIONAL":
                raise IncidentConflictError(
                    f"Incident '{incident_id}' is '{record.status}' and "
                    "cannot be re-triggered."
                )

            site = SITE_CONFIGS[record.site_id]
            profile = get_site_telemetry_profile(record.site_id)

            sensor_dict: dict[str, Any] = {}
            if payload.sensor_reading is not None:
                sensor_dict = {
                    k: v
                    for k, v in payload.sensor_reading.model_dump().items()
                    if v is not None
                }

            if payload.blocked_points is None:
                blocked_list = [
                    {
                        "lng": site.default_hazard_point[0],
                        "lat": site.default_hazard_point[1],
                        "radius_m": profile.default_hazard_radius_m,
                    }
                ]
            else:
                blocked_list = [
                    pt.model_dump() for pt in payload.blocked_points
                ]

            initial_state = build_initial_incident_state(
                incident_id=record.incident_id,
                site_id=record.site_id,
                origin=record.origin,
                destination=record.destination,
                sensor_reading=sensor_dict,
                blocked_points=blocked_list,
                primary_route=record.primary_route,
            )
            return await self._run_graph_stream(record, initial_state)

    async def submit_hitl_decision(
        self,
        incident_id: str,
        decision: HitlDecisionType,
        commander_note: str = "",
    ) -> IncidentStateResponse:
        """Resume a paused HITL-409 checkpoint via Command(resume=...)."""
        record = self._require_record(incident_id)
        async with record.lock:
            if record.status != "AWAITING_APPROVAL":
                raise IncidentConflictError(
                    f"Incident '{incident_id}' is '{record.status}', not "
                    "AWAITING_APPROVAL."
                )

            return await self._run_graph_stream(
                record,
                Command(
                    resume={
                        "decision": decision,
                        "commander_note": commander_note,
                    }
                ),
            )


_ORCHESTRATOR = IncidentOrchestrator()


def get_incident_orchestrator() -> IncidentOrchestrator:
    """Return the active IncidentOrchestrator singleton."""
    return _ORCHESTRATOR


def reset_incident_orchestrator() -> None:
    """Reset the active IncidentOrchestrator state between tests."""
    _ORCHESTRATOR.reset()
