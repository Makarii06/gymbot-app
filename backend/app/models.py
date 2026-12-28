from datetime import datetime, date
from decimal import Decimal
from typing import Optional, List
from sqlalchemy import (
    BigInteger,
    String,
    Boolean,
    DateTime,
    Date,
    Text,
    ForeignKey,
    Numeric,
    Integer,
    UniqueConstraint,
    CheckConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

PKType = BigInteger().with_variant(Integer, "sqlite")


class Base(DeclarativeBase):
    pass


# ==========================================
# 1. КОРИСТУВАЧІ ТА ТРЕНЕРСТВО
# ==========================================

class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    tg_id: Mapped[int] = mapped_column(BigInteger, unique=True, index=True)
    username: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    full_name: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    is_trainer: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class TrainerRelationship(Base):
    __tablename__ = "trainer_relationships"
    __table_args__ = (
        UniqueConstraint("trainer_id", "student_id", name="uq_trainer_student"),
        CheckConstraint("trainer_id <> student_id", name="ck_trainer_not_self"),
    )

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    trainer_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    student_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(String, default="ACTIVE")
    can_view_history_after: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    trainer_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class CoachInvite(Base):
    __tablename__ = "coach_invites"

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    trainer_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    code: Mapped[str] = mapped_column(String, unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


# ==========================================
# 2. ВПРАВИ, М'ЯЗИ, НОТАТКИ ТА ТЕГИ
# ==========================================

class Tag(Base):
    __tablename__ = "tags"

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String, unique=True, index=True)
    is_system: Mapped[bool] = mapped_column(Boolean, default=False)

    exercise_tags: Mapped[List["ExerciseTag"]] = relationship("ExerciseTag", back_populates="tag")


class UserTag(Base):
    __tablename__ = "user_tags"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    tag_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True)


class MuscleGroup(Base):
    __tablename__ = "muscle_groups"
    __table_args__ = (
        CheckConstraint("body_region IN ('upper', 'lower', 'core')", name="ck_muscle_group_body_region"),
        CheckConstraint("view_side IN ('front', 'back', 'both')", name="ck_muscle_group_view_side"),
    )

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    parent_group_id: Mapped[Optional[int]] = mapped_column(
        BigInteger, ForeignKey("muscle_groups.id", ondelete="CASCADE"), nullable=True
    )
    name: Mapped[str] = mapped_column(String, unique=True)
    slug: Mapped[str] = mapped_column(String, unique=True, index=True, nullable=False)
    body_region: Mapped[str] = mapped_column(String, nullable=False)
    view_side: Mapped[str] = mapped_column(String, nullable=False)

    parent: Mapped[Optional["MuscleGroup"]] = relationship(
        "MuscleGroup", remote_side=[id], back_populates="children"
    )
    children: Mapped[List["MuscleGroup"]] = relationship(
        "MuscleGroup", back_populates="parent", cascade="all, delete-orphan"
    )
    exercise_muscles: Mapped[List["ExerciseMuscle"]] = relationship("ExerciseMuscle", back_populates="muscle_group")


class Exercise(Base):
    __tablename__ = "exercises"
    __table_args__ = (
        CheckConstraint(
            "(is_system = true AND owner_id IS NULL) OR (is_system = false AND owner_id IS NOT NULL)",
            name="ck_exercise_system_owner",
        ),
        CheckConstraint("tracking_type IN ('reps', 'duration')", name="ck_exercise_tracking_type"),
    )

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    owner_id: Mapped[Optional[int]] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=True
    )
    source_exercise_id: Mapped[Optional[int]] = mapped_column(
        BigInteger, ForeignKey("exercises.id", ondelete="SET NULL"), nullable=True
    )

    name: Mapped[str] = mapped_column(String, index=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    details: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    tracking_type: Mapped[str] = mapped_column(
        String, nullable=False, default="reps", server_default="reps"
    )
    is_system: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    archived_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    exercise_tags: Mapped[List["ExerciseTag"]] = relationship(
        "ExerciseTag", back_populates="exercise", cascade="all, delete-orphan"
    )
    muscles: Mapped[List["ExerciseMuscle"]] = relationship(
        "ExerciseMuscle", back_populates="exercise", cascade="all, delete-orphan"
    )
    media: Mapped[List["ExerciseMedia"]] = relationship(
        "ExerciseMedia",
        back_populates="exercise",
        cascade="all, delete-orphan",
        order_by="ExerciseMedia.position",
    )
    personal_notes: Mapped[List["UserExerciseNote"]] = relationship(
        "UserExerciseNote", back_populates="exercise", cascade="all, delete-orphan"
    )


class ExerciseMedia(Base):
    __tablename__ = "exercise_media"

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    exercise_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("exercises.id", ondelete="CASCADE"))
    url: Mapped[str] = mapped_column(String)
    media_type: Mapped[str] = mapped_column(String, default="image")
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    exercise: Mapped["Exercise"] = relationship("Exercise", back_populates="media")


class ExerciseTag(Base):
    __tablename__ = "exercise_tags"

    exercise_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True)
    tag_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True)

    exercise: Mapped["Exercise"] = relationship("Exercise", back_populates="exercise_tags")
    tag: Mapped["Tag"] = relationship("Tag", back_populates="exercise_tags")


class ExerciseMuscle(Base):
    __tablename__ = "exercise_muscles"
    __table_args__ = (
        CheckConstraint(
            "role IN ('primary', 'secondary', 'stabilizer')",
            name="ck_exercise_muscle_role",
        ),
        CheckConstraint(
            "activation_weight >= 0.05 AND activation_weight <= 1.00",
            name="ck_exercise_muscle_weight",
        ),
    )

    exercise_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True)
    muscle_group_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("muscle_groups.id", ondelete="CASCADE"), primary_key=True
    )
    role: Mapped[str] = mapped_column(
        String, nullable=False, default="primary", server_default="primary"
    )
    activation_weight: Mapped[Decimal] = mapped_column(
        Numeric(3, 2), nullable=False, default=Decimal("1.00"), server_default="1.00"
    )

    exercise: Mapped["Exercise"] = relationship("Exercise", back_populates="muscles")
    muscle_group: Mapped["MuscleGroup"] = relationship("MuscleGroup", back_populates="exercise_muscles")


class UserExerciseNote(Base):
    __tablename__ = "user_exercise_notes"
    __table_args__ = (
        UniqueConstraint("user_id", "exercise_id", name="uq_user_exercise_note"),
    )

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    exercise_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("exercises.id", ondelete="CASCADE"))
    note: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    exercise: Mapped["Exercise"] = relationship("Exercise", back_populates="personal_notes")


# ==========================================
# 3. ПРОГРАМИ ТА ШАБЛОНИ ТРЕНУВАНЬ
# ==========================================

class WorkoutProgram(Base):
    __tablename__ = "workout_programs"

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    owner_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    assigned_student_id: Mapped[Optional[int]] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    source_program_id: Mapped[Optional[int]] = mapped_column(
        BigInteger, ForeignKey("workout_programs.id", ondelete="SET NULL"), nullable=True
    )

    title: Mapped[str] = mapped_column(String)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    days: Mapped[List["WorkoutDay"]] = relationship(
        "WorkoutDay",
        back_populates="program",
        cascade="all, delete-orphan",
        order_by="WorkoutDay.position",
    )


class WorkoutDay(Base):
    __tablename__ = "workout_days"

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    owner_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    program_id: Mapped[Optional[int]] = mapped_column(
        BigInteger, ForeignKey("workout_programs.id", ondelete="CASCADE"), nullable=True, index=True
    )
    position: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    source_workout_day_id: Mapped[Optional[int]] = mapped_column(
        BigInteger, ForeignKey("workout_days.id", ondelete="SET NULL"), nullable=True
    )

    title: Mapped[str] = mapped_column(String)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    program: Mapped[Optional["WorkoutProgram"]] = relationship("WorkoutProgram", back_populates="days")
    exercises: Mapped[List["WorkoutExercise"]] = relationship(
        "WorkoutExercise",
        back_populates="workout_day",
        cascade="all, delete-orphan",
        order_by="WorkoutExercise.position",
    )


class WorkoutExercise(Base):
    __tablename__ = "workout_exercises"

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    workout_day_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("workout_days.id", ondelete="CASCADE"))
    exercise_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("exercises.id", ondelete="RESTRICT"))
    position: Mapped[int] = mapped_column(Integer)
    note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    workout_day: Mapped["WorkoutDay"] = relationship("WorkoutDay", back_populates="exercises")
    exercise: Mapped["Exercise"] = relationship("Exercise")
    sets: Mapped[List["WorkoutSetTemplate"]] = relationship(
        "WorkoutSetTemplate",
        back_populates="workout_exercise",
        cascade="all, delete-orphan",
        order_by="WorkoutSetTemplate.position",
    )


class WorkoutSetTemplate(Base):
    __tablename__ = "workout_set_templates"

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    workout_exercise_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("workout_exercises.id", ondelete="CASCADE")
    )
    position: Mapped[int] = mapped_column(Integer)
    target_reps: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    target_reps_max: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    target_weight: Mapped[Optional[Decimal]] = mapped_column(Numeric(6, 2), nullable=True)
    target_duration_sec: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    target_rpe: Mapped[Optional[Decimal]] = mapped_column(Numeric(3, 1), nullable=True)
    is_warmup: Mapped[bool] = mapped_column(Boolean, default=False)

    workout_exercise: Mapped["WorkoutExercise"] = relationship("WorkoutExercise", back_populates="sets")


# ==========================================
# 4. РЕАЛЬНІ ТРЕНУВАЛЬНІ СЕСІЇ (АКТИВНІСТЬ)
# ==========================================

class TrainingSession(Base):
    __tablename__ = "training_sessions"
    __table_args__ = (
        CheckConstraint("status IN ('PLANNED', 'IN_PROGRESS', 'DONE')", name="ck_session_status"),
        CheckConstraint(
            "student_feedback_rating IS NULL OR (student_feedback_rating >= 1 AND student_feedback_rating <= 5)",
            name="ck_session_feedback_rating",
        ),
    )

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    owner_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    trainer_id: Mapped[Optional[int]] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    source_workout_day_id: Mapped[Optional[int]] = mapped_column(
        BigInteger, ForeignKey("workout_days.id", ondelete="SET NULL"), nullable=True
    )

    title: Mapped[str] = mapped_column(String)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String, default="PLANNED")
    planned_date: Mapped[date] = mapped_column(Date, index=True)
    rest_duration_seconds: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, default=90)
    is_editable_by_student: Mapped[bool] = mapped_column(Boolean, default=True)
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    student_feedback_rating: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    student_feedback_comment: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    exercises: Mapped[List["SessionExercise"]] = relationship(
        "SessionExercise",
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="SessionExercise.position",
    )


class SessionExercise(Base):
    __tablename__ = "session_exercises"

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    session_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("training_sessions.id", ondelete="CASCADE"))
    exercise_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("exercises.id", ondelete="RESTRICT"))
    position: Mapped[int] = mapped_column(Integer)
    note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    session: Mapped["TrainingSession"] = relationship("TrainingSession", back_populates="exercises")
    exercise: Mapped[Optional["Exercise"]] = relationship("Exercise")
    sets: Mapped[List["SessionExerciseSet"]] = relationship(
        "SessionExerciseSet",
        back_populates="session_exercise",
        cascade="all, delete-orphan",
        order_by="SessionExerciseSet.position",
    )


class SessionExerciseSet(Base):
    __tablename__ = "session_exercise_sets"

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    session_exercise_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("session_exercises.id", ondelete="CASCADE")
    )
    position: Mapped[int] = mapped_column(Integer)

    planned_reps: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    planned_reps_max: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    planned_weight: Mapped[Optional[Decimal]] = mapped_column(Numeric(6, 2), nullable=True)
    planned_duration_sec: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    planned_rpe: Mapped[Optional[Decimal]] = mapped_column(Numeric(3, 1), nullable=True)

    actual_reps: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    actual_weight: Mapped[Optional[Decimal]] = mapped_column(Numeric(6, 2), nullable=True)
    actual_duration_sec: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    actual_rpe: Mapped[Optional[Decimal]] = mapped_column(Numeric(3, 1), nullable=True)

    completed: Mapped[bool] = mapped_column(Boolean, default=False)
    is_warmup: Mapped[bool] = mapped_column(Boolean, default=False)
    is_extra: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )

    session_exercise: Mapped["SessionExercise"] = relationship("SessionExercise", back_populates="sets")


# ==========================================
# 5. АНТРОПОМЕТРІЯ (ЗАМІРИ ТІЛА)
# ==========================================

class BodyMeasurement(Base):
    __tablename__ = "body_measurements"
    __table_args__ = (
        UniqueConstraint("user_id", "measurement_date", name="uq_user_measurement_date"),
    )

    id: Mapped[int] = mapped_column(PKType, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    measurement_date: Mapped[date] = mapped_column(Date)

    weight_kg: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2), nullable=True)
    body_fat_percent: Mapped[Optional[Decimal]] = mapped_column(Numeric(4, 2), nullable=True)
    chest_cm: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2), nullable=True)
    waist_cm: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2), nullable=True)
    hips_cm: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2), nullable=True)
    arm_cm: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2), nullable=True)
    thigh_cm: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2), nullable=True)
    calf_cm: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
