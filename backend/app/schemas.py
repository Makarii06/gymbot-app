from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field


# ==========================================
# 0. СХЕМИ КОРИСТУВАЧА
# ==========================================
class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tg_id: int
    username: Optional[str] = None
    full_name: Optional[str] = None
    is_trainer: bool
    is_admin: bool = False
    created_at: Optional[datetime] = None


# ==========================================
# 1. СХЕМИ ДЛЯ ГРУП М'ЯЗІВ, ТЕГІВ ТА НОТАТОК
# ==========================================
class MuscleGroupBase(BaseModel):
    name: str
    parent_group_id: Optional[int] = None


class MuscleGroupResponse(MuscleGroupBase):
    model_config = ConfigDict(from_attributes=True)

    id: int


class TagResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    is_system: bool


class TagCreate(BaseModel):
    name: str


class ExerciseNoteUpsert(BaseModel):
    note: str


class ExerciseNoteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    exercise_id: int
    note: str
    updated_at: datetime


# ==========================================
# 2. СХЕМИ ДЛЯ МЕДІА ВПРАВ
# ==========================================
class ExerciseMediaResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    exercise_id: int
    url: str
    media_type: str
    position: int


# ==========================================
# 3. СХЕМИ ДЛЯ ВПРАВ
# ==========================================
class ExerciseMuscleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    muscle_group_id: int
    muscle_group: Optional[MuscleGroupResponse] = None


class ExerciseCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    description: Optional[str] = None
    is_system: bool = False
    muscle_group_ids: List[int] = []
    tag_names: List[str] = []


class ExerciseUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=100)
    description: Optional[str] = None
    is_system: Optional[bool] = None
    muscle_group_ids: Optional[List[int]] = None
    tag_names: Optional[List[str]] = None


class ExerciseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_id: Optional[int] = None
    source_exercise_id: Optional[int] = None
    name: str
    description: Optional[str] = None
    is_system: bool
    archived_at: Optional[datetime] = None
    created_at: datetime
    tags: List[TagResponse] = []
    muscles: List[ExerciseMuscleResponse] = []
    media: List[ExerciseMediaResponse] = []
    personal_note: Optional[str] = None
    already_saved: bool = False


# ==========================================
# 4. СХЕМИ ДЛЯ ПІДХОДІВ ТА ВПРАВ У ШАБЛОНАХ
# ==========================================
class WorkoutSetTemplateCreate(BaseModel):
    position: int = 1
    target_reps: Optional[int] = None
    target_reps_max: Optional[int] = None
    target_weight: Optional[Decimal] = None
    target_duration_sec: Optional[int] = None
    target_rpe: Optional[Decimal] = Field(default=None, ge=Decimal("1"), le=Decimal("10"))
    is_warmup: bool = False


class WorkoutSetTemplateUpdate(BaseModel):
    target_reps: Optional[int] = None
    target_reps_max: Optional[int] = None
    target_weight: Optional[Decimal] = None
    target_duration_sec: Optional[int] = None
    target_rpe: Optional[Decimal] = Field(default=None, ge=Decimal("1"), le=Decimal("10"))
    is_warmup: Optional[bool] = None


class WorkoutSetTemplateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    workout_exercise_id: int
    position: int
    target_reps: Optional[int] = None
    target_reps_max: Optional[int] = None
    target_weight: Optional[Decimal] = None
    target_duration_sec: Optional[int] = None
    target_rpe: Optional[Decimal] = None
    is_warmup: bool


class WorkoutExerciseAddRequest(BaseModel):
    exercise_id: int
    note: Optional[str] = None
    with_initial_set: bool = False


class WorkoutExerciseNoteUpdate(BaseModel):
    note: Optional[str] = None


class ExerciseReorderItem(BaseModel):
    we_id: int
    position: int


class WorkoutExerciseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    workout_day_id: int
    exercise_id: int
    position: int
    note: Optional[str] = None
    sets: List[WorkoutSetTemplateResponse] = []
    exercise: Optional[ExerciseResponse] = None


# ==========================================
# 5. СХЕМИ ДЛЯ ТРЕНУВАЛЬНИХ ДНІВ ТА ПРОГРАМ
# ==========================================
class WorkoutDayCreate(BaseModel):
    title: str
    description: Optional[str] = None


class WorkoutDayUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None


class WorkoutDayResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_id: int
    program_id: Optional[int] = None
    position: Optional[int] = None
    source_workout_day_id: Optional[int] = None
    title: str
    description: Optional[str] = None
    created_at: datetime


class WorkoutDayDetailResponse(WorkoutDayResponse):
    exercises: List[WorkoutExerciseResponse] = []


class WorkoutProgramCreate(BaseModel):
    title: str
    description: Optional[str] = None


class WorkoutProgramUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None


class WorkoutProgramResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_id: int
    source_program_id: Optional[int] = None
    title: str
    description: Optional[str] = None
    created_at: datetime


class ProgramDayCreate(BaseModel):
    title: str
    description: Optional[str] = None


# ==========================================
# 6. СХЕМИ ДЛЯ РЕАЛЬНИХ ТРЕНУВАЛЬНИХ СЕСІЙ
# ==========================================
class SessionExerciseSetCreate(BaseModel):
    planned_reps: Optional[int] = None
    planned_reps_max: Optional[int] = None
    planned_weight: Optional[Decimal] = None
    planned_duration_sec: Optional[int] = None
    planned_rpe: Optional[Decimal] = Field(default=None, ge=Decimal("1"), le=Decimal("10"))
    is_warmup: bool = False


class SessionExerciseSetUpdate(BaseModel):
    planned_reps: Optional[int] = None
    planned_reps_max: Optional[int] = None
    planned_weight: Optional[Decimal] = None
    planned_duration_sec: Optional[int] = None
    planned_rpe: Optional[Decimal] = Field(default=None, ge=Decimal("1"), le=Decimal("10"))
    actual_reps: Optional[int] = None
    actual_weight: Optional[Decimal] = None
    actual_duration_sec: Optional[int] = None
    actual_rpe: Optional[Decimal] = Field(default=None, ge=Decimal("1"), le=Decimal("10"))
    completed: Optional[bool] = None
    is_warmup: Optional[bool] = None


class SessionExerciseReorderItem(BaseModel):
    se_id: int
    position: int


class SessionExerciseSetResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    session_exercise_id: int
    position: int
    planned_reps: Optional[int] = None
    planned_reps_max: Optional[int] = None
    planned_weight: Optional[Decimal] = None
    planned_duration_sec: Optional[int] = None
    planned_rpe: Optional[Decimal] = None
    actual_reps: Optional[int] = None
    actual_weight: Optional[Decimal] = None
    actual_duration_sec: Optional[int] = None
    actual_rpe: Optional[Decimal] = None
    completed: bool
    is_warmup: bool


class LastSetInfo(BaseModel):
    reps: Optional[int] = None
    weight: Optional[float] = None
    duration_sec: Optional[int] = None
    rpe: Optional[float] = None
    is_warmup: bool = False
    date: str


class SessionExerciseAddRequest(BaseModel):
    exercise_id: int
    note: Optional[str] = None
    with_initial_set: bool = False


class SessionExerciseUpdate(BaseModel):
    note: Optional[str] = None


class SessionExerciseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    session_id: int
    exercise_id: int
    position: int
    note: Optional[str] = None
    sets: List[SessionExerciseSetResponse] = []
    exercise: Optional[ExerciseResponse] = None
    last_sets: List[LastSetInfo] = []


class TrainingSessionCreate(BaseModel):
    title: str
    planned_date: date
    description: Optional[str] = None
    rest_duration_seconds: Optional[int] = 90
    from_workout_day_id: Optional[int] = None
    start_immediately: bool = False
    assign_to_student_id: Optional[int] = None
    is_editable_by_student: bool = True
    notify_student: bool = True


class TrainingSessionUpdate(BaseModel):
    title: Optional[str] = None
    planned_date: Optional[date] = None
    description: Optional[str] = None
    rest_duration_seconds: Optional[int] = None
    is_editable_by_student: Optional[bool] = None


class TrainingSessionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_id: int
    trainer_id: Optional[int] = None
    source_workout_day_id: Optional[int] = None
    title: str
    description: Optional[str] = None
    status: str
    planned_date: date
    rest_duration_seconds: Optional[int] = 90
    is_editable_by_student: bool
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None
    created_at: datetime


class TrainingSessionDetailResponse(TrainingSessionResponse):
    exercises: List[SessionExerciseResponse] = []


# ==========================================
# 7. СХЕМИ ДЛЯ АНТРОПОМЕТРІЇ (ЗАМІРИ)
# ==========================================
class BodyMeasurementCreate(BaseModel):
    measurement_date: date
    weight_kg: Optional[Decimal] = None
    body_fat_percent: Optional[Decimal] = None
    chest_cm: Optional[Decimal] = None
    waist_cm: Optional[Decimal] = None
    hips_cm: Optional[Decimal] = None
    arm_cm: Optional[Decimal] = None
    thigh_cm: Optional[Decimal] = None
    calf_cm: Optional[Decimal] = None


class BodyMeasurementResponse(BodyMeasurementCreate):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    created_at: datetime


# ==========================================
# 8. СХЕМИ ДЛЯ ТРЕНЕРСТВА (COACHING)
# ==========================================
class CoachingInviteResponse(BaseModel):
    code: str
    url: str
    expires_at: datetime


class TrainerRelationshipResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    trainer_id: int
    student_id: int
    status: str
    can_view_history_after: Optional[date] = None
    created_at: datetime
    has_active_session: bool = False
    user_info: UserResponse


# ==========================================
# 9. ВНУТРІШНІ СХЕМИ ДЛЯ БОТА
# ==========================================
class BotRegisterUserRequest(BaseModel):
    tg_id: int
    username: Optional[str] = None
    full_name: Optional[str] = None


class BotRegisterUserResponse(BaseModel):
    user_id: int
    is_new_user: bool


class BotConsumeInviteRequest(BaseModel):
    tg_id: int
    code: str


class BotConsumeInviteResponse(BaseModel):
    valid: bool
    reason: Optional[str] = None
    trainer_id: Optional[int] = None
    trainer_name: Optional[str] = None


class BotAcceptCoachRequest(BaseModel):
    tg_id: int
    code: str
    view_full_history: bool = True
