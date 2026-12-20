"""add rpe and reps_max columns

Revision ID: 0002_add_rpe_and_reps_max
Revises: 0001_initial_schema
Create Date: 2026-12-20 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0002_add_rpe_and_reps_max"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("workout_set_templates", sa.Column("target_reps_max", sa.Integer(), nullable=True))
    op.add_column("workout_set_templates", sa.Column("target_rpe", sa.Numeric(3, 1), nullable=True))
    op.add_column("session_exercise_sets", sa.Column("planned_reps_max", sa.Integer(), nullable=True))
    op.add_column("session_exercise_sets", sa.Column("planned_rpe", sa.Numeric(3, 1), nullable=True))
    op.add_column("session_exercise_sets", sa.Column("actual_rpe", sa.Numeric(3, 1), nullable=True))


def downgrade() -> None:
    op.drop_column("session_exercise_sets", "actual_rpe")
    op.drop_column("session_exercise_sets", "planned_rpe")
    op.drop_column("session_exercise_sets", "planned_reps_max")
    op.drop_column("workout_set_templates", "target_rpe")
    op.drop_column("workout_set_templates", "target_reps_max")
