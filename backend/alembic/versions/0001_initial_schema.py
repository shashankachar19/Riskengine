"""Initial RiskEngine relational schema (tenants, incidents, telemetry, traces, hitl).

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-07 17:34:00
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0001_initial_schema"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create the 5 core persistence and audit tables."""
    op.create_table(
        "tenants",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_table(
        "incidents",
        sa.Column("id", sa.String(length=80), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("site_id", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("origin_json", sa.JSON(), nullable=True),
        sa.Column("destination_json", sa.JSON(), nullable=True),
        sa.Column("primary_route_json", sa.JSON(), nullable=True),
        sa.Column("alternate_route_json", sa.JSON(), nullable=True),
        sa.Column("proposal_json", sa.JSON(), nullable=True),
        sa.Column("commander_note", sa.Text(), nullable=False),
        sa.Column("replan_count", sa.Integer(), nullable=False),
        sa.Column("exposed_crew_count", sa.Integer(), nullable=False),
        sa.Column("response_time_s", sa.Float(), nullable=True),
        sa.Column("replan_latency_s", sa.Float(), nullable=True),
        sa.Column("pii_redactions_count", sa.Integer(), nullable=False),
        sa.Column("audit_id", sa.String(length=80), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_incidents_tenant_id", "incidents", ["tenant_id"])
    op.create_index("ix_incidents_site_id", "incidents", ["site_id"])

    op.create_table(
        "telemetry_events",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("incident_id", sa.String(length=80), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("sensor_id", sa.String(length=80), nullable=False),
        sa.Column("metric_name", sa.String(length=80), nullable=False),
        sa.Column("value", sa.Float(), nullable=False),
        sa.Column("unit", sa.String(length=32), nullable=False),
        sa.Column("threshold", sa.Float(), nullable=False),
        sa.Column("breached", sa.Boolean(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["incident_id"], ["incidents.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_telemetry_events_incident_id",
        "telemetry_events",
        ["incident_id"],
    )
    op.create_index(
        "ix_telemetry_events_tenant_id",
        "telemetry_events",
        ["tenant_id"],
    )

    op.create_table(
        "agent_tool_traces",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("incident_id", sa.String(length=80), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("agent_name", sa.String(length=64), nullable=False),
        sa.Column("tool_name", sa.String(length=80), nullable=False),
        sa.Column("args_summary", sa.Text(), nullable=False),
        sa.Column("result_summary", sa.Text(), nullable=False),
        sa.Column("latency_ms", sa.Float(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["incident_id"], ["incidents.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_agent_tool_traces_incident_id",
        "agent_tool_traces",
        ["incident_id"],
    )
    op.create_index(
        "ix_agent_tool_traces_tenant_id",
        "agent_tool_traces",
        ["tenant_id"],
    )

    op.create_table(
        "hitl_decisions",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("incident_id", sa.String(length=80), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("commander_id", sa.String(length=80), nullable=False),
        sa.Column("decision", sa.String(length=32), nullable=False),
        sa.Column("commander_note", sa.Text(), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["incident_id"], ["incidents.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_hitl_decisions_incident_id",
        "hitl_decisions",
        ["incident_id"],
    )
    op.create_index(
        "ix_hitl_decisions_tenant_id",
        "hitl_decisions",
        ["tenant_id"],
    )


def downgrade() -> None:
    """Drop all 5 persistence tables cleanly."""
    op.drop_index("ix_hitl_decisions_tenant_id", table_name="hitl_decisions")
    op.drop_index("ix_hitl_decisions_incident_id", table_name="hitl_decisions")
    op.drop_table("hitl_decisions")

    op.drop_index("ix_agent_tool_traces_tenant_id", table_name="agent_tool_traces")
    op.drop_index(
        "ix_agent_tool_traces_incident_id", table_name="agent_tool_traces"
    )
    op.drop_table("agent_tool_traces")

    op.drop_index("ix_telemetry_events_tenant_id", table_name="telemetry_events")
    op.drop_index("ix_telemetry_events_incident_id", table_name="telemetry_events")
    op.drop_table("telemetry_events")

    op.drop_index("ix_incidents_site_id", table_name="incidents")
    op.drop_index("ix_incidents_tenant_id", table_name="incidents")
    op.drop_table("incidents")

    op.drop_table("tenants")
