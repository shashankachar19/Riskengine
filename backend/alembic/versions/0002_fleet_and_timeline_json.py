"""Add fleet_manifest, added_resources, avoided_corridors, and operational_timeline JSON columns.

Revision ID: 0002_fleet_and_timeline_json
Revises: 0001_initial_schema
Create Date: 2026-12-09 14:15:00
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0002_fleet_and_timeline_json"
down_revision: Union[str, Sequence[str], None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Extend incidents table cleanly on SQLite and PostgreSQL."""
    with op.batch_alter_table("incidents") as batch_op:
        batch_op.add_column(sa.Column("fleet_manifest_json", sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column("added_resources_json", sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column("avoided_corridors_json", sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column("operational_timeline_json", sa.JSON(), nullable=True))


def downgrade() -> None:
    """Drop added fleet and timeline columns on downgrade."""
    with op.batch_alter_table("incidents") as batch_op:
        batch_op.drop_column("operational_timeline_json")
        batch_op.drop_column("avoided_corridors_json")
        batch_op.drop_column("added_resources_json")
        batch_op.drop_column("fleet_manifest_json")
