"""Add citizen_reports_json and corridor_clearance_json columns to incidents table.

Revision ID: 0003_citizen_reports_and_clearance
Revises: 0002_fleet_and_timeline_json
Create Date: 2026-12-09 14:40:00
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0003_citizen_reports_and_clearance"
down_revision: Union[str, Sequence[str], None] = "0002_fleet_and_timeline_json"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Extend incidents table cleanly on SQLite and PostgreSQL."""
    with op.batch_alter_table("incidents") as batch_op:
        batch_op.add_column(sa.Column("citizen_reports_json", sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column("corridor_clearance_json", sa.JSON(), nullable=True))


def downgrade() -> None:
    """Drop citizen_reports_json and corridor_clearance_json columns on downgrade."""
    with op.batch_alter_table("incidents") as batch_op:
        batch_op.drop_column("corridor_clearance_json")
        batch_op.drop_column("citizen_reports_json")
