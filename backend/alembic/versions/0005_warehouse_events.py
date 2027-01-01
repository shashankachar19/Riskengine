"""Separate decision history from the current warehouse snapshot."""
from alembic import op
import sqlalchemy as sa

revision = "0005_warehouse_events"
down_revision = "0004_warehouse_runs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "warehouse_events",
        sa.Column("run_id", sa.String(36), sa.ForeignKey("warehouse_runs.id"), primary_key=True),
        sa.Column("revision", sa.Integer, primary_key=True),
        sa.Column("payload", sa.JSON, nullable=False),
    )


def downgrade() -> None:
    op.drop_table("warehouse_events")
