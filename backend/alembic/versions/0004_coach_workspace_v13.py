"""coach workspace v1.3 fields

Revision ID: 0004_coach_workspace_v13
Revises: 0003_muscle_hierarchy_v12
Create Date: 2026-12-25 18:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0004_coach_workspace_v13"
down_revision: Union[str, None] = "0003_muscle_hierarchy_v12"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("trainer_relationships", sa.Column("trainer_note", sa.Text(), nullable=True))

    op.add_column("workout_programs", sa.Column("assigned_student_id", sa.BigInteger(), nullable=True))
    op.create_index(
        "ix_workout_programs_assigned_student_id",
        "workout_programs",
        ["assigned_student_id"],
        unique=False,
    )
    op.create_foreign_key(
        "fk_workout_programs_assigned_student",
        "workout_programs",
        "users",
        ["assigned_student_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.add_column("training_sessions", sa.Column("reviewed_at", sa.DateTime(), nullable=True))
    op.add_column("training_sessions", sa.Column("student_feedback_rating", sa.Integer(), nullable=True))
    op.add_column("training_sessions", sa.Column("student_feedback_comment", sa.Text(), nullable=True))
    op.create_check_constraint(
        "ck_session_feedback_rating",
        "training_sessions",
        "student_feedback_rating IS NULL OR (student_feedback_rating >= 1 AND student_feedback_rating <= 5)",
    )

    op.add_column(
        "session_exercise_sets",
        sa.Column("is_extra", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )


def downgrade() -> None:
    op.drop_column("session_exercise_sets", "is_extra")

    op.drop_constraint("ck_session_feedback_rating", "training_sessions", type_="check")
    op.drop_column("training_sessions", "student_feedback_comment")
    op.drop_column("training_sessions", "student_feedback_rating")
    op.drop_column("training_sessions", "reviewed_at")

    op.drop_constraint("fk_workout_programs_assigned_student", "workout_programs", type_="foreignkey")
    op.drop_index("ix_workout_programs_assigned_student_id", table_name="workout_programs")
    op.drop_column("workout_programs", "assigned_student_id")

    op.drop_column("trainer_relationships", "trainer_note")
