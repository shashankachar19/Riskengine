"""SQLAlchemy 2.x ORM models for RiskEngine persistence and audit logs."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def _utc_now() -> datetime:
    """Return timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    """Declarative base for all RiskEngine relational tables."""


class Tenant(Base):
    """Isolated organization / authority tenant."""

    __tablename__ = "tenants"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utc_now,
        nullable=False,
    )

    incidents: Mapped[list[Incident]] = relationship(
        back_populates="tenant",
        cascade="all, delete-orphan",
    )


class Incident(Base):
    """Persisted crisis incident lifecycle, routes, and measured audit metrics."""

    __tablename__ = "incidents"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("tenants.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    site_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="OPERATIONAL")
    origin_json: Mapped[Any] = mapped_column(JSON, nullable=True)
    destination_json: Mapped[Any] = mapped_column(JSON, nullable=True)
    primary_route_json: Mapped[Any] = mapped_column(JSON, nullable=True)
    alternate_route_json: Mapped[Any] = mapped_column(JSON, nullable=True)
    proposal_json: Mapped[Any] = mapped_column(JSON, nullable=True)
    fleet_manifest_json: Mapped[Any] = mapped_column(JSON, nullable=True)
    added_resources_json: Mapped[Any] = mapped_column(JSON, nullable=True)
    avoided_corridors_json: Mapped[Any] = mapped_column(JSON, nullable=True)
    operational_timeline_json: Mapped[Any] = mapped_column(JSON, nullable=True)
    citizen_reports_json: Mapped[Any] = mapped_column(JSON, nullable=True)
    corridor_clearance_json: Mapped[Any] = mapped_column(JSON, nullable=True)
    commander_note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    replan_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    exposed_crew_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    response_time_s: Mapped[float | None] = mapped_column(Float, nullable=True)
    replan_latency_s: Mapped[float | None] = mapped_column(Float, nullable=True)
    pii_redactions_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    audit_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utc_now,
        nullable=False,
    )
    resolved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    tenant: Mapped[Tenant] = relationship(back_populates="incidents")
    telemetry_events: Mapped[list[TelemetryEventRecord]] = relationship(
        back_populates="incident",
        cascade="all, delete-orphan",
        order_by="TelemetryEventRecord.id",
    )
    agent_tool_traces: Mapped[list[AgentToolTraceRecord]] = relationship(
        back_populates="incident",
        cascade="all, delete-orphan",
        order_by="AgentToolTraceRecord.id",
    )
    hitl_decisions: Mapped[list[HitlDecisionRecord]] = relationship(
        back_populates="incident",
        cascade="all, delete-orphan",
        order_by="HitlDecisionRecord.id",
    )


class TelemetryEventRecord(Base):
    """Persisted sensor reading and fault-injection event log."""

    __tablename__ = "telemetry_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    incident_id: Mapped[str] = mapped_column(
        String(80),
        ForeignKey("incidents.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    tenant_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("tenants.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    sensor_id: Mapped[str] = mapped_column(String(80), nullable=False)
    metric_name: Mapped[str] = mapped_column(String(80), nullable=False)
    value: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    threshold: Mapped[float] = mapped_column(Float, nullable=False)
    breached: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utc_now,
        nullable=False,
    )

    incident: Mapped[Incident] = relationship(back_populates="telemetry_events")


class AgentToolTraceRecord(Base):
    """Persisted PII-redacted agent tool execution audit record."""

    __tablename__ = "agent_tool_traces"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    incident_id: Mapped[str] = mapped_column(
        String(80),
        ForeignKey("incidents.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    tenant_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("tenants.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    agent_name: Mapped[str] = mapped_column(String(64), nullable=False)
    tool_name: Mapped[str] = mapped_column(String(80), nullable=False)
    args_summary: Mapped[str] = mapped_column(Text, nullable=False)
    result_summary: Mapped[str] = mapped_column(Text, nullable=False)
    latency_ms: Mapped[float] = mapped_column(Float, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utc_now,
        nullable=False,
    )

    incident: Mapped[Incident] = relationship(back_populates="agent_tool_traces")


class HitlDecisionRecord(Base):
    """Persisted human commander HITL-409 decision record."""

    __tablename__ = "hitl_decisions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    incident_id: Mapped[str] = mapped_column(
        String(80),
        ForeignKey("incidents.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    tenant_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("tenants.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    commander_id: Mapped[str] = mapped_column(String(80), nullable=False)
    decision: Mapped[str] = mapped_column(String(32), nullable=False)
    commander_note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    decided_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utc_now,
        nullable=False,
    )

    incident: Mapped[Incident] = relationship(back_populates="hitl_decisions")


class WarehouseRun(Base):
    """One isolated logistics exercise. Revision is the approval concurrency guard."""

    __tablename__ = "warehouse_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), ForeignKey("tenants.id"), index=True)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    snapshot: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)


class WarehouseEvent(Base):
    """Insert-only decision journal, written in the same transaction as the run."""

    __tablename__ = "warehouse_events"
    run_id: Mapped[str] = mapped_column(String(36), ForeignKey("warehouse_runs.id"), primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, primary_key=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
