"""Persist revisioned warehouse simulations."""
from alembic import op
import sqlalchemy as sa

revision = "0004_warehouse_runs"
down_revision = "0003_citizen_reports_and_clearance"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "warehouse_runs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(64), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("revision", sa.Integer, nullable=False),
        sa.Column("snapshot", sa.JSON, nullable=False),
    )
    op.create_index("ix_warehouse_runs_tenant_id", "warehouse_runs", ["tenant_id"])


def downgrade() -> None:
    op.drop_table("warehouse_runs")
