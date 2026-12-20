"""WebSocket connection manager and DB-persisted LangGraph incident orchestrator."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from datetime import datetime, timezone
import time
from typing import Any
from uuid import uuid4

from fastapi import WebSocket
from langgraph.types import Command

from backend.app.agents.graph import (
    IncidentStatus,
    _normalize_blocked_points,
    build_incident_graph,
    build_initial_incident_state,
    get_checkpointer,
    reset_checkpointer,
)
from backend.app.agents.tools import (
    build_operational_timeline,
    build_site_fleet_states,
    get_site_telemetry_profile,
    run_compute_route,
    run_ingest_citizen_report,
    run_validate_corridor_impact,
)
from backend.app.db.repository import IncidentRepository
from backend.app.db.session import get_session_factory
from backend.app.routing.sites import SITE_CONFIGS
from backend.app.routing.solver import UnknownSiteError
from backend.app.schemas.incidents import (
    AuditReportResponse,
    CitizenReportRequest,
    CreateIncidentRequest,
    IncidentStateResponse,
    InjectBlockageRequest,
    RoutePayloadResponse,
    TelemetryIngestionRequest,
    ToolTraceResponse,
    TriggerIncidentRequest,
)
from backend.app.schemas.protocol import (
    AgentThoughtEvent,
    CitizenReportIngestedEvent,
    GeoJsonLngLat,
    HitlDecisionType,
    HitlRequiredEvent,
    PrimaryVsAlternateDelta,
    RISK_ENGINE_EVENT_ADAPTER,
    ToolCallEvent,
)
from backend.app.security.guardrails import (
    evaluate_citizen_guardrail,
    normalize_sanitized_directive,
)
from backend.app.security.sanitizer import sanitize_commander_note, sanitize_payload, sanitize_text


class IncidentNotFoundError(KeyError):
    """Raised when an incident_id does not exist in persistence or memory."""


class IncidentConflictError(RuntimeError):
    """Raised when an operation violates current incident lifecycle state."""


class CrossTenantAccessError(PermissionError):
    """Raised when a caller attempts to access another tenant's incident."""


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
    """Mutable session cache tracked alongside database persistence."""

    incident_id: str
    tenant_id: str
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
    pii_redactions_count: int = 0
    tool_traces: list[dict[str, Any]] = field(default_factory=list)
    events: list[dict[str, Any]] = field(default_factory=list)
    fleet_manifest: list[dict[str, Any]] = field(default_factory=list)
    added_resources: list[dict[str, Any]] = field(default_factory=list)
    excluded_units: list[str] = field(default_factory=list)
    avoided_corridors: list[str] = field(default_factory=list)
    operational_timeline: list[dict[str, Any]] = field(default_factory=list)
    citizen_reports: list[dict[str, Any]] = field(default_factory=list)
    corridor_clearance: dict[str, Any] | None = None
    audit_id: str | None = None
    resolution: dict[str, Any] | None = None
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


class IncidentOrchestrator:
    """Coordinates RBAC-scoped triggers, LangGraph streams, and DB audits."""

    def __init__(self) -> None:
        self.ws_manager = ConnectionManager()
        self._incidents: dict[str, IncidentRecord] = {}
        self._bound_checkpointer = get_checkpointer()
        self._graph = build_incident_graph(checkpointer=self._bound_checkpointer)

    def _active_graph(self) -> Any:
        """Return compiled StateGraph synchronized with active checkpointer."""
        cp = get_checkpointer()
        if cp is not self._bound_checkpointer:
            self._bound_checkpointer = cp
            self._graph = build_incident_graph(checkpointer=cp)
        return self._graph

    def _repository(self) -> IncidentRepository:
        """Construct repository bound to the currently active SQLAlchemy Engine."""
        return IncidentRepository(get_session_factory())

    def reset(self) -> None:
        """Clear in-memory caches and reset checkpointer between tests."""
        self._incidents.clear()
        self.ws_manager.clear()
        reset_checkpointer()
        self._bound_checkpointer = get_checkpointer()
        self._graph = build_incident_graph(checkpointer=self._bound_checkpointer)

    def has_incident(self, incident_id: str) -> bool:
        """Return True if incident_id exists in memory cache or DB."""
        if incident_id in self._incidents:
            return True
        return self._repository().get_incident_tenant(incident_id) is not None

    def get_incident_tenant(self, incident_id: str) -> str | None:
        """Return owning tenant_id for incident_id without exposing incident data."""
        cached = self._incidents.get(incident_id)
        if cached is not None:
            return cached.tenant_id
        return self._repository().get_incident_tenant(incident_id)

    def get_site_id(self, incident_id: str) -> str | None:
        """Return configured site_id for incident_id if present."""
        cached = self._incidents.get(incident_id)
        if cached is not None:
            return cached.site_id
        owner = self._repository().get_incident_tenant(incident_id)
        if owner is None:
            return None
        row = self._repository().get_incident(incident_id, tenant_id=owner)
        return row.site_id if row is not None else None

    def _load_or_require_record(
        self,
        incident_id: str,
        tenant_id: str,
    ) -> IncidentRecord:
        """Return cached or DB-hydrated IncidentRecord enforcing tenant_id ownership."""
        cached = self._incidents.get(incident_id)
        if cached is not None:
            if cached.tenant_id != tenant_id:
                raise CrossTenantAccessError(
                    "Cross-tenant access denied for this incident."
                )
            return cached

        repo = self._repository()
        owner_tenant = repo.get_incident_tenant(incident_id)
        if owner_tenant is None:
            raise IncidentNotFoundError(f"Unknown incident_id '{incident_id}'.")
        if owner_tenant != tenant_id:
            raise CrossTenantAccessError(
                "Cross-tenant access denied for this incident."
            )

        bundle = repo.get_audit_bundle(incident_id, tenant_id=tenant_id)
        if bundle is None:
            raise IncidentNotFoundError(f"Unknown incident_id '{incident_id}'.")

        inc = bundle["incident"]
        origin_raw = inc["origin"] or [0.0, 0.0]
        dest_raw = inc["destination"] or [0.0, 0.0]
        resolution_payload = (
            {
                "audit_id": inc["audit_id"],
                "response_time_s": inc["response_time_s"],
                "replan_latency_s": inc["replan_latency_s"],
                "tool_calls_count": len(bundle["agent_tool_traces"]),
            }
            if inc["status"] == "RESOLVED"
            else None
        )
        hydrated = IncidentRecord(
            incident_id=inc["id"],
            tenant_id=inc["tenant_id"],
            site_id=inc["site_id"],
            origin=(float(origin_raw[0]), float(origin_raw[1])),
            destination=(float(dest_raw[0]), float(dest_raw[1])),
            status=inc["status"],
            primary_route=inc["primary_route"],
            alternate_route=inc["alternate_route"],
            proposal=inc["proposal"],
            commander_note=inc["commander_note"],
            replan_count=int(inc["replan_count"]),
            exposed_crew_count=int(inc["exposed_crew_count"]),
            pii_redactions_count=int(inc["pii_redactions_count"]),
            tool_traces=[
                {
                    "tool_name": tr["tool_name"],
                    "args_summary": tr["args_summary"],
                    "result_summary": tr["result_summary"],
                    "latency_ms": tr["latency_ms"],
                }
                for tr in bundle["agent_tool_traces"]
            ],
            events=[],
            fleet_manifest=list(
                bundle.get("fleet_manifest")
                or build_site_fleet_states(inc["site_id"])
            ),
            added_resources=list(bundle.get("added_resources") or []),
            excluded_units=list(
                ((inc.get("proposal") or {}).get("applied_constraints") or {}).get(
                    "excluded_unit_ids", []
                )
            ),
            avoided_corridors=list(bundle.get("avoided_corridors") or []),
            operational_timeline=list(bundle.get("operational_timeline") or []),
            citizen_reports=list(bundle.get("citizen_reports") or []),
            corridor_clearance=bundle.get("corridor_clearance"),
            audit_id=inc["audit_id"],
            resolution=resolution_payload,
        )
        self._incidents[incident_id] = hydrated
        return hydrated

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
            tenant_id=record.tenant_id,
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
            pii_redactions_count=record.pii_redactions_count,
            tool_traces=traces,
            events=list(record.events),
            fleet_manifest=list(record.fleet_manifest),  # type: ignore[arg-type]
            added_resources=list(record.added_resources),  # type: ignore[arg-type]
            excluded_units=list(record.excluded_units),
            avoided_corridors=list(record.avoided_corridors),
            operational_timeline=list(record.operational_timeline),  # type: ignore[arg-type]
            citizen_reports=list(record.citizen_reports),  # type: ignore[arg-type]
            corridor_clearance=record.corridor_clearance,  # type: ignore[arg-type]
            audit_id=record.audit_id,
            resolution=record.resolution,
        )

    async def create_incident(
        self,
        payload: CreateIncidentRequest,
        *,
        tenant_id: str,
    ) -> IncidentStateResponse:
        """Initialize and persist incident state with baseline ground route."""
        site = SITE_CONFIGS.get(payload.site_id)
        if site is None:
            known = ", ".join(sorted(SITE_CONFIGS.keys()))
            raise UnknownSiteError(
                f"Unknown site_id '{payload.site_id}'. Configured sites: {known}."
            )

        profile = get_site_telemetry_profile(payload.site_id)
        incident_id = payload.incident_id or f"inc-{payload.site_id}-{uuid4().hex[:8]}"
        if self.has_incident(incident_id):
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
        primary_dict = {
            "site_id": primary_res.site_id,
            "route_id": primary_res.route_id,
            "route_label": primary_res.route_label,
            "coordinates": [list(pt) for pt in primary_res.coordinates],
            "distance_km": primary_res.distance_km,
            "eta_seconds": primary_res.eta_seconds,
            "mode": primary_res.mode,
            "blocked_edges_count": primary_res.blocked_edges_count,
            "ground_reachable": primary_res.ground_reachable,
            "contingency_type": primary_res.contingency_type,
        }
        exposed_count = profile.sector_crew[profile.default_sector]
        initial_fleet = build_site_fleet_states(payload.site_id)

        self._repository().create_incident(
            incident_id=incident_id,
            tenant_id=tenant_id,
            site_id=payload.site_id,
            status="OPERATIONAL",
            origin=list(origin),
            destination=list(destination),
            primary_route=primary_dict,
            exposed_crew_count=exposed_count,
            fleet_manifest=initial_fleet,
            operational_timeline=[],
        )

        record = IncidentRecord(
            incident_id=incident_id,
            tenant_id=tenant_id,
            site_id=payload.site_id,
            origin=origin,
            destination=destination,
            status="OPERATIONAL",
            primary_route=primary_dict,
            exposed_crew_count=exposed_count,
            fleet_manifest=initial_fleet,
        )
        self._incidents[incident_id] = record
        return self._to_response(record)

    def get_incident(
        self,
        incident_id: str,
        *,
        tenant_id: str,
    ) -> IncidentStateResponse:
        """Return serialized snapshot after checking tenant ownership."""
        record = self._load_or_require_record(incident_id, tenant_id)
        return self._to_response(record)

    def get_audit_report(
        self,
        incident_id: str,
        *,
        tenant_id: str,
    ) -> AuditReportResponse:
        """Fetch database-backed compliance audit report strictly scoped to tenant."""
        repo = self._repository()
        owner = repo.get_incident_tenant(incident_id)
        if owner is None:
            raise IncidentNotFoundError(f"Unknown incident_id '{incident_id}'.")
        if owner != tenant_id:
            raise CrossTenantAccessError(
                "Cross-tenant access denied for incident audit report."
            )

        bundle = repo.get_audit_bundle(incident_id, tenant_id=tenant_id)
        if bundle is None:
            raise IncidentNotFoundError(f"Unknown incident_id '{incident_id}'.")

        site_id = bundle["incident"]["site_id"]
        profile = get_site_telemetry_profile(site_id)
        return AuditReportResponse(
            incident=bundle["incident"],
            telemetry_events=bundle["telemetry_events"],
            agent_tool_traces=bundle["agent_tool_traces"],
            hitl_decisions=bundle["hitl_decisions"],
            pii_redactions_count=int(
                bundle["incident"]["pii_redactions_count"]
            ),
            compliance_authority=profile.authority,
            fleet_manifest=list(bundle.get("fleet_manifest") or []),
            added_resources=list(bundle.get("added_resources") or []),
            excluded_units=list(
                ((bundle["incident"].get("proposal") or {}).get("applied_constraints") or {}).get(
                    "excluded_unit_ids", []
                )
            ),
            avoided_corridors=list(bundle.get("avoided_corridors") or []),
            operational_timeline=list(bundle.get("operational_timeline") or []),
            citizen_reports=list(bundle.get("citizen_reports") or []),
            corridor_clearance=bundle.get("corridor_clearance"),
        )

    async def _run_graph_stream(
        self,
        record: IncidentRecord,
        graph_input: Any,
        *,
        record_breach_telemetry: bool = True,
        extra_redactions: int = 0,
    ) -> IncidentStateResponse:
        """Execute graph stream, broadcast WS frames, and persist DB audit state."""
        repo = self._repository()
        graph = self._active_graph()
        config = {"configurable": {"thread_id": record.incident_id}}
        saw_interrupt = False

        async for mode, chunk in graph.astream(
            graph_input,
            config=config,
            stream_mode=["updates", "custom"],
        ):
            if mode == "custom" and isinstance(chunk, dict):
                validated = RISK_ENGINE_EVENT_ADAPTER.validate_python(chunk)
                serialized = validated.model_dump(mode="json")
                record.events.append(serialized)
                await self.ws_manager.broadcast(record.incident_id, serialized)

                ev_type = serialized["type"]
                if ev_type == "TOOL_CALL":
                    repo.record_tool_trace(
                        incident_id=record.incident_id,
                        tenant_id=record.tenant_id,
                        agent_name=serialized["agent_name"],
                        tool_name=serialized["tool_name"],
                        args_summary=serialized["args_summary"],
                        result_summary=serialized["result_summary"],
                        latency_ms=float(serialized["latency_ms"]),
                    )
                elif ev_type == "TELEMETRY_BREACH" and record_breach_telemetry:
                    val = float(serialized["reading_value"])
                    thresh = float(serialized["threshold_value"])
                    repo.record_telemetry_event(
                        incident_id=record.incident_id,
                        tenant_id=record.tenant_id,
                        sensor_id=serialized["sensor_id"],
                        metric_name=serialized["metric_name"],
                        value=val,
                        unit=serialized["unit"],
                        threshold=thresh,
                        breached=val >= thresh,
                    )
            elif (
                mode == "updates"
                and isinstance(chunk, dict)
                and "__interrupt__" in chunk
            ):
                saw_interrupt = True

        snapshot = await graph.aget_state(config)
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
        record.pii_redactions_count = max(
            record.pii_redactions_count + extra_redactions,
            int(values.get("pii_redactions_count", 0)) + extra_redactions,
        )
        preserved_citizen_traces = [
            tr
            for tr in record.tool_traces
            if tr.get("tool_name") in {"ingest_citizen_report", "validate_corridor_impact"}
        ]
        graph_traces = list(values.get("tool_traces", record.tool_traces))
        merged_traces = list(graph_traces)
        for ctr in preserved_citizen_traces:
            if ctr not in merged_traces:
                merged_traces.insert(0, ctr)
        record.tool_traces = merged_traces
        record.fleet_manifest = list(values.get("fleet_manifest", record.fleet_manifest))
        record.added_resources = list(values.get("added_resources", record.added_resources))
        record.excluded_units = list(values.get("excluded_units", record.excluded_units))
        record.avoided_corridors = list(
            values.get("avoided_corridors", record.avoided_corridors)
        )
        record.operational_timeline = list(
            values.get("operational_timeline", record.operational_timeline)
        )
        if values.get("citizen_reports"):
            merged_reports = list(record.citizen_reports)
            seen_rids = {str(r.get("report_id", "")) for r in merged_reports if r.get("report_id")}
            for rep in values.get("citizen_reports") or []:
                rid = str(rep.get("report_id", ""))
                if not rid or rid not in seen_rids:
                    merged_reports.append(dict(rep))
                    if rid:
                        seen_rids.add(rid)
            record.citizen_reports = merged_reports
        if values.get("corridor_clearance") is not None:
            record.corridor_clearance = values.get("corridor_clearance")
        record.audit_id = values.get("audit_id", record.audit_id)
        record.resolution = values.get("resolution", record.resolution)

        if record.status == "RESOLVED" and record.resolution is not None:
            repo.update_incident_resolution(
                incident_id=record.incident_id,
                tenant_id=record.tenant_id,
                status=record.status,
                replan_count=record.replan_count,
                response_time_s=float(record.resolution["response_time_s"]),
                replan_latency_s=float(record.resolution["replan_latency_s"]),
                pii_redactions_count=record.pii_redactions_count,
                audit_id=record.audit_id,
                resolved_at=datetime.now(timezone.utc),
                alternate_route=record.alternate_route,
                proposal=record.proposal,
                commander_note=record.commander_note,
                fleet_manifest=record.fleet_manifest,
                added_resources=record.added_resources,
                avoided_corridors=record.avoided_corridors,
                operational_timeline=record.operational_timeline,
                citizen_reports=record.citizen_reports,
                corridor_clearance=record.corridor_clearance,
            )
        else:
            repo.update_incident_progress(
                incident_id=record.incident_id,
                tenant_id=record.tenant_id,
                status=record.status,
                alternate_route=record.alternate_route,
                proposal=record.proposal,
                commander_note=record.commander_note,
                replan_count=record.replan_count,
                exposed_crew_count=record.exposed_crew_count,
                replan_latency_s=float(values.get("replan_latency_s", 0.0001)),
                pii_redactions_count=record.pii_redactions_count,
                fleet_manifest=record.fleet_manifest,
                added_resources=record.added_resources,
                avoided_corridors=record.avoided_corridors,
                operational_timeline=record.operational_timeline,
                citizen_reports=record.citizen_reports,
                corridor_clearance=record.corridor_clearance,
            )

        return self._to_response(record)

    async def _trigger_unlocked(
        self,
        record: IncidentRecord,
        payload: TriggerIncidentRequest,
        *,
        record_breach_telemetry: bool = True,
        extra_redactions: int = 0,
    ) -> IncidentStateResponse:
        if record.status != "OPERATIONAL":
            raise IncidentConflictError(
                f"Incident '{record.incident_id}' is '{record.status}' and "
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
            blocked_list = [pt.model_dump() for pt in payload.blocked_points]

        initial_state = build_initial_incident_state(
            incident_id=record.incident_id,
            site_id=record.site_id,
            origin=record.origin,
            destination=record.destination,
            sensor_reading=sensor_dict,
            blocked_points=blocked_list,
            primary_route=record.primary_route,
            citizen_reports=list(record.citizen_reports),
        )
        return await self._run_graph_stream(
            record,
            initial_state,
            record_breach_telemetry=record_breach_telemetry,
            extra_redactions=extra_redactions,
        )

    async def trigger_incident(
        self,
        incident_id: str,
        payload: TriggerIncidentRequest,
        *,
        tenant_id: str,
    ) -> IncidentStateResponse:
        """Start the 7-agent workflow on incident_id up to HITL-409 pause."""
        record = self._load_or_require_record(incident_id, tenant_id)
        async with record.lock:
            return await self._trigger_unlocked(record, payload)

    async def submit_hitl_decision(
        self,
        incident_id: str,
        decision: HitlDecisionType,
        commander_note: str = "",
        *,
        tenant_id: str,
        commander_id: str = "COMMANDER",
    ) -> IncidentStateResponse:
        """Persist human decision and resume checkpointed HITL-409 execution."""
        record = self._load_or_require_record(incident_id, tenant_id)
        async with record.lock:
            if record.status != "AWAITING_APPROVAL":
                raise IncidentConflictError(
                    f"Incident '{incident_id}' is '{record.status}', not "
                    "AWAITING_APPROVAL."
                )

            note_san = sanitize_commander_note(commander_note)
            sanitized_note = normalize_sanitized_directive(
                note_san.text,
                note_san.injection_detected,
                commander_note,
            )
            self._repository().record_hitl_decision(
                incident_id=record.incident_id,
                tenant_id=record.tenant_id,
                commander_id=sanitize_text(commander_id).text,
                decision=decision,
                commander_note=sanitized_note,
            )

            raw_directive_redacted = sanitize_text(commander_note).text.strip()
            return await self._run_graph_stream(
                record,
                Command(
                    resume={
                        "decision": decision,
                        "commander_note": sanitized_note,
                        "raw_directive_redacted": raw_directive_redacted,
                    }
                ),
                extra_redactions=note_san.redactions_count,
            )

    async def ingest_telemetry(
        self,
        incident_id: str,
        payload: TelemetryIngestionRequest,
        *,
        tenant_id: str,
    ) -> IncidentStateResponse:
        """Persist live sensor reading and auto-trigger LangGraph on threshold breach."""
        record = self._load_or_require_record(incident_id, tenant_id)
        async with record.lock:
            profile = get_site_telemetry_profile(record.site_id)
            sanitized_meta = sanitize_payload(payload.metadata)
            sensor_san = sanitize_text(payload.sensor_id)
            metric_san = sanitize_text(payload.metric_name)
            sector_san = sanitize_text(payload.sector_id)
            redactions = (
                sanitized_meta.redactions_count
                + sensor_san.redactions_count
                + metric_san.redactions_count
                + sector_san.redactions_count
            )

            breached = payload.reading_value >= profile.threshold_value
            self._repository().record_telemetry_event(
                incident_id=record.incident_id,
                tenant_id=record.tenant_id,
                sensor_id=sensor_san.text,
                metric_name=metric_san.text,
                value=payload.reading_value,
                unit=payload.unit,
                threshold=profile.threshold_value,
                breached=breached,
            )
            record.pii_redactions_count += redactions
            self._repository().update_incident_progress(
                incident_id=record.incident_id,
                tenant_id=record.tenant_id,
                status=record.status,
                pii_redactions_count=record.pii_redactions_count,
            )

            if breached and record.status == "OPERATIONAL":
                from backend.app.schemas.incidents import SensorBreachInput

                trigger_req = TriggerIncidentRequest(
                    sensor_reading=SensorBreachInput(
                        sensor_id=sensor_san.text,
                        metric_name=metric_san.text,
                        reading_value=payload.reading_value,
                        unit=payload.unit,
                        sector_id=sector_san.text,
                    )
                )
                return await self._trigger_unlocked(
                    record,
                    trigger_req,
                    record_breach_telemetry=False,
                )

            return self._to_response(record)

    async def _reopen_resolved_for_replan(
        self,
        record: IncidentRecord,
        *,
        note: str,
        extra_blocked_points: list[dict[str, Any]],
        extra_citizen_report: dict[str, Any] | None = None,
        extra_tool_traces: list[dict[str, Any]] | None = None,
        extra_redactions: int = 0,
    ) -> IncidentStateResponse:
        """Re-open a RESOLVED LangGraph thread when a new blockage hits post-dispatch."""
        graph = self._active_graph()
        config = {"configurable": {"thread_id": record.incident_id}}
        snapshot = await graph.aget_state(config)
        values = dict(snapshot.values or {})

        merged_blocks = _normalize_blocked_points(
            [*values.get("blocked_points", []), *extra_blocked_points]
        )
        prior_edges = values.get("alternate_route_edge_keys") or []
        updated_rejected = list(values.get("rejected_routes_edges") or [])
        if prior_edges:
            updated_rejected.append([list(edge) for edge in prior_edges])

        updated_reports = [dict(r) for r in (values.get("citizen_reports") or record.citizen_reports)]
        if extra_citizen_report is not None:
            rep_id = str(extra_citizen_report.get("report_id", ""))
            if not rep_id or not any(str(r.get("report_id", "")) == rep_id for r in updated_reports):
                updated_reports.append(dict(extra_citizen_report))

        next_replan_count = int(values.get("replan_count", record.replan_count)) + 1
        state_update: dict[str, Any] = {
            "hitl_decision": "reject_replan",
            "commander_note": note,
            "blocked_points": merged_blocks,
            "citizen_reports": updated_reports,
            "rejected_routes_edges": updated_rejected,
            "replan_count": next_replan_count,
            "replan_started_at": time.perf_counter(),
            "status": "REPLANNING",
            "audit_id": None,
            "resolution": None,
        }
        if extra_tool_traces:
            state_update["tool_traces"] = list(extra_tool_traces)

        await graph.aupdate_state(config, state_update, as_node="hitl_gate")
        record.status = "REPLANNING"
        record.audit_id = None
        record.resolution = None
        return await self._run_graph_stream(
            record,
            None,
            record_breach_telemetry=False,
            extra_redactions=extra_redactions,
        )

    async def inject_blockage(
        self,
        incident_id: str,
        payload: InjectBlockageRequest,
        *,
        tenant_id: str,
    ) -> IncidentStateResponse:
        """Persist clicked hazard coordinate, recompute cumulative graph bypass, pause at HITL-409."""
        record = self._load_or_require_record(incident_id, tenant_id)
        async with record.lock:
            if record.status == "FAILED":
                raise IncidentConflictError(
                    f"Cannot inject hazard on incident in '{record.status}' state."
                )

            label_san = sanitize_commander_note(payload.label)
            self._repository().record_telemetry_event(
                incident_id=record.incident_id,
                tenant_id=record.tenant_id,
                sensor_id="MAP-CLICK-BLOCKAGE",
                metric_name="corridor_blockage_radius",
                value=payload.radius_m,
                unit="m",
                threshold=0.0,
                breached=True,
            )

            injected_point = {
                "lng": payload.lng,
                "lat": payload.lat,
                "radius_m": payload.radius_m,
            }
            cumulative_points = _normalize_blocked_points(
                [
                    *(pt.model_dump() for pt in (payload.blocked_points or [])),
                    injected_point,
                ]
            )

            if record.status == "OPERATIONAL":
                from backend.app.schemas.routing import BlockedPointRequest

                return await self._trigger_unlocked(
                    record,
                    TriggerIncidentRequest(
                        blocked_points=[
                            BlockedPointRequest(
                                lng=pt["lng"],
                                lat=pt["lat"],
                                radius_m=pt["radius_m"],
                            )
                            for pt in cumulative_points
                        ]
                    ),
                    extra_redactions=label_san.redactions_count,
                )

            note = (
                f"Live hazard injected at [{payload.lng:.5f}, {payload.lat:.5f}]: "
                f"{label_san.text}."
            )
            if record.status == "RESOLVED":
                return await self._reopen_resolved_for_replan(
                    record,
                    note=note,
                    extra_blocked_points=cumulative_points,
                    extra_redactions=label_san.redactions_count,
                )

            return await self._run_graph_stream(
                record,
                Command(
                    resume={
                        "decision": "reject_replan",
                        "commander_note": note,
                        "extra_blocked_points": cumulative_points,
                    }
                ),
                extra_redactions=label_san.redactions_count,
            )

    async def _emit_and_archive_event(
        self,
        record: IncidentRecord,
        event_model: Any,
    ) -> dict[str, Any]:
        """Validate, store, and WebSocket-broadcast an out-of-band orchestrator event."""
        serialized = RISK_ENGINE_EVENT_ADAPTER.validate_python(
            event_model.model_dump(mode="json")
        ).model_dump(mode="json")
        record.events.append(serialized)
        await self.ws_manager.broadcast(record.incident_id, serialized)
        return serialized

    async def submit_citizen_report(
        self,
        incident_id: str,
        payload: CitizenReportRequest,
        *,
        tenant_id: str,
    ) -> IncidentStateResponse:
        """Sanitize citizen/operator report FIRST, check corridor impact, trigger replan only if hit."""
        record = self._load_or_require_record(incident_id, tenant_id)
        async with record.lock:
            if record.status == "FAILED":
                raise IncidentConflictError(
                    f"Cannot ingest citizen report on incident in '{record.status}' state."
                )

            cit_guard = evaluate_citizen_guardrail(payload.report_text)
            if cit_guard.allowed and payload.channel_source:
                cit_guard = evaluate_citizen_guardrail(payload.channel_source)
            if cit_guard.allowed and payload.media_ref:
                cit_guard = evaluate_citizen_guardrail(payload.media_ref)

            report_san = sanitize_commander_note(payload.report_text, max_length=600)
            channel_san = (
                sanitize_text(payload.channel_source)
                if payload.channel_source
                else None
            )
            contact_raw = (payload.reporter_contact or "").strip()
            contact_san = sanitize_text(contact_raw) if contact_raw else None
            contact_redacted = bool(contact_raw)
            contact_redactions = (
                max(1, contact_san.redactions_count)
                if contact_redacted and contact_san is not None
                else 0
            )
            media_raw = (payload.media_ref or "").strip()
            media_san = sanitize_text(media_raw) if media_raw else None
            total_redactions = (
                report_san.redactions_count
                + (channel_san.redactions_count if channel_san else 0)
                + (media_san.redactions_count if media_san else 0)
                + contact_redactions
            )
            sanitized_summary = (
                "Quarantined field submission (advisory guardrail triggered)."
                if not cit_guard.allowed
                else (report_san.text or "Reported corridor obstruction.")
            )

            repo = self._repository()
            ingest_rec, ingest_trace = run_ingest_citizen_report(
                site_id=record.site_id,
                coord=payload.coord,
                sanitized_report=sanitized_summary,
                channel_source=channel_san.text if channel_san else None,
                source_mode=payload.source_mode,
                radius_m=payload.radius_m,
                hazard_type=payload.hazard_type,
                media_ref=media_san.text[:160] if media_san and media_san.text else None,
                reporter_contact_redacted=contact_redacted,
                pii_redactions_count=total_redactions,
                guardrail_blocked=not cit_guard.allowed,
                guardrail_reason=cit_guard.reason_code if not cit_guard.allowed else "",
            )

            active_route = record.alternate_route or record.primary_route or {}
            active_coords = [
                (float(pt[0]), float(pt[1]))
                for pt in (active_route.get("coordinates") or [])
            ]
            final_report, impact_trace = run_validate_corridor_impact(
                site_id=record.site_id,
                report_record=ingest_rec,
                active_route_coords=active_coords,
            )

            if not cit_guard.allowed:
                await self._emit_and_archive_event(
                    record,
                    AgentThoughtEvent(
                        incident_id=record.incident_id,
                        agent_name="CitizenIntel",
                        step="citizen_guardrail_blocked",
                        summary=f"{cit_guard.reason_code}: {cit_guard.summary}",
                    ),
                )

            await self._emit_and_archive_event(
                record,
                AgentThoughtEvent(
                    incident_id=record.incident_id,
                    agent_name="CitizenIntel",
                    step="citizen_report_ingested",
                    summary=(
                        f"{final_report['channel_source']}: {final_report['sanitized_report']} "
                        f"-> {final_report['status_label']} "
                        f"({final_report['invalidated_edges_count']} edge(s) impacted)."
                    ),
                ),
            )

            for tr in (ingest_trace, impact_trace):
                tr_dict = tr.to_dict()
                record.tool_traces.append(tr_dict)
                repo.record_tool_trace(
                    incident_id=record.incident_id,
                    tenant_id=record.tenant_id,
                    agent_name="CitizenIntel",
                    tool_name=tr.tool_name,
                    args_summary=tr.args_summary,
                    result_summary=tr.result_summary,
                    latency_ms=tr.latency_ms,
                )
                await self._emit_and_archive_event(
                    record,
                    ToolCallEvent(
                        incident_id=record.incident_id,
                        agent_name="CitizenIntel",
                        tool_name=tr.tool_name,
                        args_summary=tr.args_summary,
                        result_summary=tr.result_summary,
                        latency_ms=tr.latency_ms,
                    ),
                )

            repo.record_telemetry_event(
                incident_id=record.incident_id,
                tenant_id=record.tenant_id,
                sensor_id=f"CITIZEN-{final_report['channel_source'].replace(' ', '-')}",
                metric_name="citizen_corridor_impact_m",
                value=float(final_report["distance_to_route_m"]),
                unit="m",
                threshold=float(payload.radius_m),
                breached=bool(final_report["corridor_impacted"]),
            )

            record.citizen_reports.append(final_report)
            record.pii_redactions_count += total_redactions

            if active_route:
                profile = get_site_telemetry_profile(record.site_id)
                route_mode_val = "aerial" if active_route.get("mode") == "aerial" else "ground"
                proposal = record.proposal or {}
                unit_label = str(proposal.get("responder_unit_label") or profile.backup_unit_label)
                record.operational_timeline = build_operational_timeline(
                    site_id=record.site_id,
                    sensor_id=profile.sensor_id,
                    reading_value=profile.default_reading,
                    threshold_value=profile.threshold_value,
                    unit=profile.unit,
                    exposed_crew_count=record.exposed_crew_count,
                    route_label=str(active_route.get("route_label", "ACTIVE CORRIDOR")),
                    distance_km=float(active_route.get("distance_km", 0.0)),
                    route_eta_seconds=float(active_route.get("eta_seconds", 0.0)),
                    route_mode=route_mode_val,
                    unit_label=unit_label,
                    unit_capacity=6,
                    replan_count=record.replan_count,
                    status=record.status,
                    tool_traces=record.tool_traces,
                    citizen_reports=record.citizen_reports,
                    corridor_clearance=record.corridor_clearance,
                )

            await self._emit_and_archive_event(
                record,
                CitizenReportIngestedEvent(
                    incident_id=record.incident_id,
                    report=final_report,  # type: ignore[arg-type]
                    operational_timeline=record.operational_timeline,  # type: ignore[arg-type]
                ),
            )

            repo.update_incident_progress(
                incident_id=record.incident_id,
                tenant_id=record.tenant_id,
                status=record.status,
                pii_redactions_count=record.pii_redactions_count,
                operational_timeline=record.operational_timeline,
                citizen_reports=record.citizen_reports,
            )

            # Anti-spoofing gate (< 0.75) + off-corridor check: never sever edges or trigger HITL-409.
            if not final_report.get("verified", True) or not final_report["corridor_impacted"]:
                return self._to_response(record)

            injected_point = {
                "lng": float(final_report["coord"][0]),
                "lat": float(final_report["coord"][1]),
                "radius_m": float(payload.radius_m),
            }

            if record.status == "OPERATIONAL":
                from backend.app.schemas.routing import BlockedPointRequest

                return await self._trigger_unlocked(
                    record,
                    TriggerIncidentRequest(
                        blocked_points=[
                            BlockedPointRequest(
                                lng=float(final_report["coord"][0]),
                                lat=float(final_report["coord"][1]),
                                radius_m=float(payload.radius_m),
                            )
                        ]
                    ),
                )

            road_hint = (
                f" ({', '.join(final_report['impacted_road_names'][:2])})"
                if final_report.get("impacted_road_names")
                else ""
            )
            citizen_note = (
                f"{final_report['channel_source']} field report{road_hint}: "
                f"{final_report['sanitized_report']}"
            )
            if record.status == "RESOLVED":
                return await self._reopen_resolved_for_replan(
                    record,
                    note=citizen_note,
                    extra_blocked_points=[injected_point],
                    extra_citizen_report=final_report,
                    extra_tool_traces=[ingest_trace.to_dict(), impact_trace.to_dict()],
                )

            return await self._run_graph_stream(
                record,
                Command(
                    resume={
                        "decision": "reject_replan",
                        "commander_note": citizen_note,
                        "extra_blocked_points": [injected_point],
                        "extra_citizen_report": final_report,
                        "extra_tool_traces": [ingest_trace.to_dict(), impact_trace.to_dict()],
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
