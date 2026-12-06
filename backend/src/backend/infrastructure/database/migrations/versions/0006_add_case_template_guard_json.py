"""Add per-case reply guard JSON to case_template

Revision ID: 0006
Revises: 0005

Multi-case support moves reply guard definitions from a single hardcoded
case_001 file into case_template.guard_json, storing each published case's raw
guard.json object alongside its static definition while leaving content_hash
unchanged so already-published hashes stay valid. Existing case_template rows
start with guard_json = NULL (model generation fails closed to fixed replies
for them until re-running import_case backfills guard_json). Downgrade drops
the check constraint and column.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006"
down_revision: str | Sequence[str] | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "case_template",
        sa.Column("guard_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.create_check_constraint(
        op.f("ck_case_template_guard_json"),
        "case_template",
        "guard_json IS NULL OR jsonb_typeof(guard_json) = 'object'",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_case_template_guard_json"), "case_template", type_="check")
    op.drop_column("case_template", "guard_json")
