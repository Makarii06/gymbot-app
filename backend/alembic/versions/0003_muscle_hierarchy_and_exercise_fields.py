"""muscle hierarchy v1.2 and exercise fields

Revision ID: 0003_muscle_hierarchy_v12
Revises: 0002_add_rpe_and_reps_max
Create Date: 2026-12-25 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0003_muscle_hierarchy_v12"
down_revision: Union[str, None] = "0002_add_rpe_and_reps_max"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Очищаємо стару ієрархію та зв'язки (пересів на 44 вузли / 31 листок відбудеться при старті)
    op.execute("DELETE FROM exercise_muscles")
    op.execute("DELETE FROM muscle_groups")

    # muscle_groups: slug, body_region, view_side
    op.add_column("muscle_groups", sa.Column("slug", sa.String(), nullable=False))
    op.add_column("muscle_groups", sa.Column("body_region", sa.String(), nullable=False))
    op.add_column("muscle_groups", sa.Column("view_side", sa.String(), nullable=False))
    op.create_index("ix_muscle_groups_slug", "muscle_groups", ["slug"], unique=True)
    op.create_check_constraint(
        "ck_muscle_group_body_region",
        "muscle_groups",
        "body_region IN ('upper', 'lower', 'core')",
    )
    op.create_check_constraint(
        "ck_muscle_group_view_side",
        "muscle_groups",
        "view_side IN ('front', 'back', 'both')",
    )

    # exercise_muscles: role, activation_weight
    op.add_column(
        "exercise_muscles",
        sa.Column("role", sa.String(), nullable=False, server_default="primary"),
    )
    op.add_column(
        "exercise_muscles",
        sa.Column("activation_weight", sa.Numeric(3, 2), nullable=False, server_default="1.00"),
    )
    op.create_check_constraint(
        "ck_exercise_muscle_role",
        "exercise_muscles",
        "role IN ('primary', 'secondary', 'stabilizer')",
    )
    op.create_check_constraint(
        "ck_exercise_muscle_weight",
        "exercise_muscles",
        "activation_weight >= 0.05 AND activation_weight <= 1.00",
    )

    # exercises: details, tracking_type
    op.add_column("exercises", sa.Column("details", sa.Text(), nullable=True))
    op.add_column(
        "exercises",
        sa.Column("tracking_type", sa.String(), nullable=False, server_default="reps"),
    )
    op.create_check_constraint(
        "ck_exercise_tracking_type",
        "exercises",
        "tracking_type IN ('reps', 'duration')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_exercise_tracking_type", "exercises", type_="check")
    op.drop_column("exercises", "tracking_type")
    op.drop_column("exercises", "details")

    op.drop_constraint("ck_exercise_muscle_weight", "exercise_muscles", type_="check")
    op.drop_constraint("ck_exercise_muscle_role", "exercise_muscles", type_="check")
    op.drop_column("exercise_muscles", "activation_weight")
    op.drop_column("exercise_muscles", "role")

    op.drop_constraint("ck_muscle_group_view_side", "muscle_groups", type_="check")
    op.drop_constraint("ck_muscle_group_body_region", "muscle_groups", type_="check")
    op.drop_index("ix_muscle_groups_slug", table_name="muscle_groups")
    op.drop_column("muscle_groups", "view_side")
    op.drop_column("muscle_groups", "body_region")
    op.drop_column("muscle_groups", "slug")
