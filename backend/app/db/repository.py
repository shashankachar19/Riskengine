"""Tenant-scoped SQLAlchemy repository for incidents, telemetry, traces, and audits."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.app.db.models import (
    AgentToolTraceRecord,
    HitlDecisionRecord,
    Incident,
    TelemetryEventRecord,
    Tenant,
)


def _iso_or_none(dt: datetime | None) -> str | None:
    """Serialize UTC datetime to ISO-8601 string cleanly."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc).isoformat()
    return dt.astimezone(timezone.utc).isoformat()


class IncidentRepository:
    """Encapsulates tenant-scoped database persistence operations."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def ensure_tenant(self, tenant_id: str, name: str | None = None) -> Tenant:
        """Create tenant row if absent and return it."""
        with self._session_factory() as session:
            tenant = session.get(Tenant, tenant_id)
            if tenant is None:
                tenant = Tenant(
                    id=tenant_id,
                    name=name or f"Tenant {tenant_id}",
                )
                session.add(tenant)
                session.commit()
                session.refresh(tenant)
            return tenant

    def create_incident(
        self,
        *,
        incident_id: str,
        tenant_id: str,
        site_id: str,
        status: str,
        origin: Any,
        destination: Any,
        primary_route: Any,
        exposed_crew_count: int = 0,
        fleet_manifest: Any = None,
        operational_timeline: Any = None,
        citizen_reports: Any = None,
        corridor_clearance: Any = None,
    ) -> Incident:
        """Persist a new incident scoped to tenant_id."""
        with self._session_factory() as session:
            if session.get(Tenant, tenant_id) is None:
                session.add(Tenant(id=tenant_id, name=f"Tenant {tenant_id}"))
            incident = Incident(
                id=incident_id,
                tenant_id=tenant_id,
                site_id=site_id,
                status=status,
                origin_json=origin,
                destination_json=destination,
                primary_route_json=primary_route,
                exposed_crew_count=exposed_crew_count,
                fleet_manifest_json=fleet_manifest,
                operational_timeline_json=operational_timeline,
                citizen_reports_json=citizen_reports,
                corridor_clearance_json=corridor_clearance,
            )
            session.add(incident)
            session.commit()
            session.refresh(incident)
            return incident

    def get_incident(
        self,
        incident_id: str,
        tenant_id: str,
    ) -> Incident | None:
        """Fetch an incident strictly owned by tenant_id."""
        with self._session_factory() as session:
            stmt = select(Incident).where(
                Incident.id == incident_id,
                Incident.tenant_id == tenant_id,
            )
            return session.scalar(stmt)

    def get_incident_tenant(self, incident_id: str) -> str | None:
        """Return owning tenant_id for existence vs cross-tenant RBAC checks."""
        with self._session_factory() as session:
            stmt = select(Incident.tenant_id).where(Incident.id == incident_id)
            return session.scalar(stmt)

    def update_incident_progress(
        self,
        *,
        incident_id: str,
        tenant_id: str,
        status: str,
        alternate_route: Any = None,
        proposal: Any = None,
        commander_note: str | None = None,
        replan_count: int | None = None,
        exposed_crew_count: int | None = None,
        replan_latency_s: float | None = None,
        pii_redactions_count: int | None = None,
        fleet_manifest: Any = None,
        added_resources: Any = None,
        avoided_corridors: Any = None,
        operational_timeline: Any = None,
        citizen_reports: Any = None,
        corridor_clearance: Any = None,
    ) -> Incident | None:
        """Update mutable route, proposal, and replanning columns."""
        with self._session_factory() as session:
            incident = session.scalar(
                select(Incident).where(
                    Incident.id == incident_id,
                    Incident.tenant_id == tenant_id,
                )
            )
            if incident is None:
                return None

            incident.status = status
            if alternate_route is not None:
                incident.alternate_route_json = alternate_route
            if proposal is not None:
                incident.proposal_json = proposal
            if commander_note is not None:
                incident.commander_note = commander_note
            if fleet_manifest is not None:
                incident.fleet_manifest_json = fleet_manifest
            if added_resources is not None:
                incident.added_resources_json = added_resources
            if avoided_corridors is not None:
                incident.avoided_corridors_json = avoided_corridors
            if operational_timeline is not None:
                incident.operational_timeline_json = operational_timeline
            if citizen_reports is not None:
                incident.citizen_reports_json = citizen_reports
            if corridor_clearance is not None:
                incident.corridor_clearance_json = corridor_clearance
            if replan_count is not None:
                incident.replan_count = replan_count
            if exposed_crew_count is not None:
                incident.exposed_crew_count = exposed_crew_count
            if replan_latency_s is not None:
                incident.replan_latency_s = replan_latency_s
            if pii_redactions_count is not None:
                incident.pii_redactions_count = pii_redactions_count

            session.commit()
            session.refresh(incident)
            return incident

    def update_incident_resolution(
        self,
        *,
        incident_id: str,
        tenant_id: str,
        status: str,
        replan_count: int,
        response_time_s: float,
        replan_latency_s: float,
        pii_redactions_count: int,
        audit_id: str | None,
        resolved_at: datetime | None,
        alternate_route: Any = None,
        proposal: Any = None,
        commander_note: str | None = None,
        fleet_manifest: Any = None,
        added_resources: Any = None,
        avoided_corridors: Any = None,
        operational_timeline: Any = None,
        citizen_reports: Any = None,
        corridor_clearance: Any = None,
    ) -> Incident | None:
        """Persist final measured resolution metrics and closure timestamp."""
        with self._session_factory() as session:
            incident = session.scalar(
                select(Incident).where(
                    Incident.id == incident_id,
                    Incident.tenant_id == tenant_id,
                )
            )
            if incident is None:
                return None

            incident.status = status
            incident.replan_count = replan_count
            incident.response_time_s = response_time_s
            incident.replan_latency_s = replan_latency_s
            incident.pii_redactions_count = pii_redactions_count
            incident.audit_id = audit_id
            incident.resolved_at = resolved_at
            if alternate_route is not None:
                incident.alternate_route_json = alternate_route
            if proposal is not None:
                incident.proposal_json = proposal
            if commander_note is not None:
                incident.commander_note = commander_note
            if fleet_manifest is not None:
                incident.fleet_manifest_json = fleet_manifest
            if added_resources is not None:
                incident.added_resources_json = added_resources
            if avoided_corridors is not None:
                incident.avoided_corridors_json = avoided_corridors
            if operational_timeline is not None:
                incident.operational_timeline_json = operational_timeline
            if citizen_reports is not None:
                incident.citizen_reports_json = citizen_reports
            if corridor_clearance is not None:
                incident.corridor_clearance_json = corridor_clearance

            session.commit()
            session.refresh(incident)
            return incident

    def record_telemetry_event(
        self,
        *,
        incident_id: str,
        tenant_id: str,
        sensor_id: str,
        metric_name: str,
        value: float,
        unit: str,
        threshold: float,
        breached: bool,
    ) -> TelemetryEventRecord:
        """Append one telemetry reading row scoped by tenant and incident."""
        with self._session_factory() as session:
            row = TelemetryEventRecord(
                incident_id=incident_id,
                tenant_id=tenant_id,
                sensor_id=sensor_id,
                metric_name=metric_name,
                value=value,
                unit=unit,
                threshold=threshold,
                breached=breached,
            )
            session.add(row)
            session.commit()
            session.refresh(row)
            return row

    def record_tool_trace(
        self,
        *,
        incident_id: str,
        tenant_id: str,
        agent_name: str,
        tool_name: str,
        args_summary: str,
        result_summary: str,
        latency_ms: float,
    ) -> AgentToolTraceRecord:
        """Persist one redacted agent tool execution trace row."""
        with self._session_factory() as session:
            row = AgentToolTraceRecord(
                incident_id=incident_id,
                tenant_id=tenant_id,
                agent_name=agent_name,
                tool_name=tool_name,
                args_summary=args_summary,
                result_summary=result_summary,
                latency_ms=latency_ms,
            )
            session.add(row)
            session.commit()
            session.refresh(row)
            return row

    def record_hitl_decision(
        self,
        *,
        incident_id: str,
        tenant_id: str,
        commander_id: str,
        decision: str,
        commander_note: str,
    ) -> HitlDecisionRecord:
        """Persist one commander HITL-409 decision row."""
        with self._session_factory() as session:
            row = HitlDecisionRecord(
                incident_id=incident_id,
                tenant_id=tenant_id,
                commander_id=commander_id,
                decision=decision,
                commander_note=commander_note,
            )
            session.add(row)
            session.commit()
            session.refresh(row)
            return row

    def get_audit_bundle(
        self,
        incident_id: str,
        tenant_id: str,
    ) -> dict[str, Any] | None:
        """Query persisted incident, telemetry, tool traces, and HITL decisions."""
        with self._session_factory() as session:
            incident = session.scalar(
                select(Incident).where(
                    Incident.id == incident_id,
                    Incident.tenant_id == tenant_id,
                )
            )
            if incident is None:
                return None

            telemetry_rows = list(
                session.scalars(
                    select(TelemetryEventRecord)
                    .where(
                        TelemetryEventRecord.incident_id == incident_id,
                        TelemetryEventRecord.tenant_id == tenant_id,
                    )
                    .order_by(TelemetryEventRecord.id)
                )
            )
            trace_rows = list(
                session.scalars(
                    select(AgentToolTraceRecord)
                    .where(
                        AgentToolTraceRecord.incident_id == incident_id,
                        AgentToolTraceRecord.tenant_id == tenant_id,
                    )
                    .order_by(AgentToolTraceRecord.id)
                )
            )
            decision_rows = list(
                session.scalars(
                    select(HitlDecisionRecord)
                    .where(
                        HitlDecisionRecord.incident_id == incident_id,
                        HitlDecisionRecord.tenant_id == tenant_id,
                    )
                    .order_by(HitlDecisionRecord.id)
                )
            )

            return {
                "incident": {
                    "id": incident.id,
                    "tenant_id": incident.tenant_id,
                    "site_id": incident.site_id,
                    "status": incident.status,
                    "origin": incident.origin_json,
                    "destination": incident.destination_json,
                    "primary_route": incident.primary_route_json,
                    "alternate_route": incident.alternate_route_json,
                    "proposal": incident.proposal_json,
                    "commander_note": incident.commander_note,
                    "replan_count": incident.replan_count,
                    "exposed_crew_count": incident.exposed_crew_count,
                    "response_time_s": incident.response_time_s,
                    "replan_latency_s": incident.replan_latency_s,
                    "pii_redactions_count": incident.pii_redactions_count,
                    "audit_id": incident.audit_id,
                    "created_at": _iso_or_none(incident.created_at),
                    "resolved_at": _iso_or_none(incident.resolved_at),
                },
                "fleet_manifest": incident.fleet_manifest_json or [],
                "added_resources": incident.added_resources_json or [],
                "avoided_corridors": incident.avoided_corridors_json or [],
                "operational_timeline": incident.operational_timeline_json or [],
                "citizen_reports": incident.citizen_reports_json or [],
                "corridor_clearance": incident.corridor_clearance_json,
                "telemetry_events": [
                    {
                        "id": row.id,
                        "sensor_id": row.sensor_id,
                        "metric_name": row.metric_name,
                        "value": row.value,
                        "unit": row.unit,
                        "threshold": row.threshold,
                        "breached": row.breached,
                        "recorded_at": _iso_or_none(row.recorded_at),
                    }
                    for row in telemetry_rows
                ],
                "agent_tool_traces": [
                    {
                        "id": row.id,
                        "agent_name": row.agent_name,
                        "tool_name": row.tool_name,
                        "args_summary": row.args_summary,
                        "result_summary": row.result_summary,
                        "latency_ms": row.latency_ms,
                        "created_at": _iso_or_none(row.created_at),
                    }
                    for row in trace_rows
                ],
                "hitl_decisions": [
                    {
                        "id": row.id,
                        "commander_id": row.commander_id,
                        "decision": row.decision,
                        "commander_note": row.commander_note,
                        "decided_at": _iso_or_none(row.decided_at),
                    }
                    for row in decision_rows
                ],
            }
