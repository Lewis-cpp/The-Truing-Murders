"""Add optional public catalog metadata JSON to case_template

Revision ID: 0007
Revises: 0006

Stores optional public, non-spoiler catalog metadata (difficulty, estimated_minutes,
location, tags) alongside each published case template without altering content_hash,
so existing published templates stay valid and can be backfilled by re-running
import_case. Downgrade drops the check constraint and column.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007"
down_revision: str | Sequence[str] | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "case_template",
        sa.Column("metadata_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.create_check_constraint(
        op.f("ck_case_template_metadata_json"),
        "case_template",
        "metadata_json IS NULL OR jsonb_typeof(metadata_json) = 'object'",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_case_template_metadata_json"), "case_template", type_="check")
    op.drop_column("case_template", "metadata_json")
