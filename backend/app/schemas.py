from datetime import date, datetime
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

MuscleRole = Literal["primary", "secondary", "stabilizer"]
BodyRegion = Literal["upper", "lower", "core"]
ViewSide = Literal["front", "back", "both"]
TrackingType = Literal["reps", "duration"]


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
    slug: str
    body_region: BodyRegion
    view_side: ViewSide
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
class ExerciseMuscleInput(BaseModel):
    muscle_group_id: int
    role: MuscleRole = "primary"
    activation_weight: Optional[Decimal] = Field(
        default=None, ge=Decimal("0.05"), le=Decimal("1.00")
    )


class ExerciseMuscleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    muscle_group_id: int
    role: str = "primary"
    activation_weight: Decimal = Decimal("1.00")
    muscle_group: Optional[MuscleGroupResponse] = None


class ExerciseCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    description: Optional[str] = None
    details: Optional[str] = None
    tracking_type: TrackingType = "reps"
    is_system: bool = False
    muscle_group_ids: List[int] = []
    muscles: Optional[List[ExerciseMuscleInput]] = None
    tag_names: List[str] = []


class ExerciseUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=100)
    description: Optional[str] = None
    details: Optional[str] = None
    tracking_type: Optional[TrackingType] = None
    is_system: Optional[bool] = None
    muscle_group_ids: Optional[List[int]] = None
    muscles: Optional[List[ExerciseMuscleInput]] = None
    tag_names: Optional[List[str]] = None


class ExerciseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_id: Optional[int] = None
    source_exercise_id: Optional[int] = None
    name: str
    description: Optional[str] = None
    details: Optional[str] = None
    tracking_type: str = "reps"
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
    assigned_student_id: Optional[int] = None


class WorkoutProgramUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    assigned_student_id: Optional[int] = None


class WorkoutProgramCloneRequest(BaseModel):
    title: Optional[str] = None
    assigned_student_id: Optional[int] = None


class WorkoutProgramResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_id: int
    assigned_student_id: Optional[int] = None
    assigned_student_name: Optional[str] = None
    source_program_id: Optional[int] = None
    title: str
    description: Optional[str] = None
    days_count: int = 0
    day_titles: List[str] = []
    exercise_count: int = 0
    working_sets_count: int = 0
    top_muscles: List[str] = []
    muscle_highlights: dict[str, float] = {}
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
    actual_reps: Optional[int] = None
    actual_weight: Optional[Decimal] = None
    actual_duration_sec: Optional[int] = None
    actual_rpe: Optional[Decimal] = Field(default=None, ge=Decimal("1"), le=Decimal("10"))
    completed: Optional[bool] = None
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
    is_extra: bool = False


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
    exercise_id: Optional[int] = None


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
    client_today: Optional[date] = None
    is_night_window: bool = False
    duration_minutes: Optional[int] = Field(default=None, ge=0, le=1440)


class TrainingSessionUpdate(BaseModel):
    title: Optional[str] = None
    planned_date: Optional[date] = None
    description: Optional[str] = None
    rest_duration_seconds: Optional[int] = None
    is_editable_by_student: Optional[bool] = None
    client_today: Optional[date] = None
    duration_minutes: Optional[int] = Field(default=None, ge=0, le=1440)


class SessionFinishRequest(BaseModel):
    feedback_rating: Optional[int] = Field(default=None, ge=1, le=5)
    feedback_comment: Optional[str] = None
    duration_minutes: Optional[int] = Field(default=None, ge=0, le=1440)


class SessionDuplicateRequest(BaseModel):
    planned_date: date
    source_mode: Literal["plan", "actual"] = "plan"
    notify_student: bool = False
    client_today: Optional[date] = None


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
    reviewed_at: Optional[datetime] = None
    student_feedback_rating: Optional[int] = None
    student_feedback_comment: Optional[str] = None
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None
    created_at: datetime
    exercise_count: int = 0
    working_sets_count: int = 0
    completed_sets_count: int = 0
    total_sets_count: int = 0
    exercise_names: List[str] = []
    top_muscles: List[str] = []
    muscle_highlights: dict[str, float] = {}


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


class TrainerNoteUpdate(BaseModel):
    note: Optional[str] = None


class TrainerRelationshipResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    trainer_id: int
    student_id: int
    status: str
    can_view_history_after: Optional[date] = None
    trainer_note: Optional[str] = None
    created_at: datetime
    has_active_session: bool = False
    active_session_id: Optional[int] = None
    active_session_title: Optional[str] = None
    active_completed_sets: int = 0
    active_total_sets: int = 0
    unreviewed_count: int = 0
    user_info: UserResponse


class LiveSessionItem(BaseModel):
    session_id: int
    student_id: int
    student_name: str
    title: str
    started_at: Optional[datetime] = None
    completed_sets: int = 0
    total_sets: int = 0
    current_exercise_name: Optional[str] = None


class UnreviewedSessionItem(BaseModel):
    session_id: int
    student_id: int
    student_name: str
    title: str
    planned_date: date
    finished_at: Optional[datetime] = None
    completed_sets: int = 0
    planned_sets: int = 0
    extra_sets: int = 0
    avg_rpe_delta: Optional[float] = None
    feedback_rating: Optional[int] = None
    feedback_comment: Optional[str] = None


class NextProgramDayResponse(BaseModel):
    program_id: Optional[int] = None
    next_day_id: Optional[int] = None
    last_day_id: Optional[int] = None
    last_session_date: Optional[date] = None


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


# ==========================================
# 10. СХЕМИ ДЛЯ ШІ-ПОМІЧНИКА (v1.4 - v1.5)
# ==========================================
AiModelName = Literal["gemini-3.5-flash-lite", "gemini-helium"]

AiWorkspaceDraftKind = Literal[
    "exercise_create",
    "exercise_update",
    "workout_day_create",
    "workout_day_update",
    "program_create",
    "program_update",
    "session_plan",
]


class AiTranscribeResponse(BaseModel):
    text: str


class AiCommandRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)
    today: Optional[date] = None


class AiExerciseDraftMuscle(BaseModel):
    muscle_group_id: int
    role: MuscleRole = "primary"
    activation_weight: Decimal = Decimal("1.00")
    muscle_group: Optional[MuscleGroupResponse] = None


class AiExerciseDraft(BaseModel):
    name: str
    description: Optional[str] = None
    details: Optional[str] = None
    tracking_type: TrackingType = "reps"
    muscles: List[AiExerciseDraftMuscle] = []
    tag_names: List[str] = []
    tags: List[TagResponse] = []
    personal_note: Optional[str] = None


class AiSessionSetDraft(BaseModel):
    planned_reps: Optional[int] = None
    planned_reps_max: Optional[int] = None
    planned_weight: Optional[Decimal] = None
    planned_duration_sec: Optional[int] = None
    planned_rpe: Optional[Decimal] = Field(default=None, ge=Decimal("1"), le=Decimal("10"))
    is_warmup: bool = False


class AiSessionExerciseDraft(BaseModel):
    exercise_id: Optional[int] = None
    exercise_ref: Optional[str] = None
    exercise: Optional[ExerciseResponse] = None
    new_exercise: Optional[AiExerciseDraft] = None
    note: Optional[str] = None
    sets: List[AiSessionSetDraft] = []
    last_sets: List[LastSetInfo] = []


class AiSessionDraft(BaseModel):
    title: str
    description: Optional[str] = None
    planned_date: date
    rest_duration_seconds: int = 90
    assign_to_student_id: Optional[int] = None
    assign_to_student_name: Optional[str] = None
    source_workout_day_id: Optional[int] = None
    source_workout_day_ref: Optional[str] = None
    exercises: List[AiSessionExerciseDraft] = []


class AiCommandResponse(BaseModel):
    action: Literal["open_exercise_form", "open_session_planner", "message"]
    assistant_message: Optional[str] = None
    exercise_draft: Optional[AiExerciseDraft] = None
    session_draft: Optional[AiSessionDraft] = None


class AiTemplateExerciseDraft(BaseModel):
    exercise_id: Optional[int] = None
    exercise_ref: Optional[str] = None
    exercise: Optional[ExerciseResponse] = None
    note: Optional[str] = None
    sets: List[AiSessionSetDraft] = []


class AiWorkoutDayDraft(BaseModel):
    temp_id: Optional[str] = None
    day_id: Optional[int] = None
    title: str
    description: Optional[str] = None
    exercises: List[AiTemplateExerciseDraft] = []


class AiProgramDraft(BaseModel):
    title: str
    description: Optional[str] = None
    assign_to_student_id: Optional[int] = None
    assign_to_student_name: Optional[str] = None
    days: List[AiWorkoutDayDraft] = []


class AiWorkspaceDraftItem(BaseModel):
    temp_id: str
    kind: AiWorkspaceDraftKind
    title: str
    depends_on: List[str] = []
    exercise_id: Optional[int] = None
    workout_day_id: Optional[int] = None
    program_id: Optional[int] = None
    exercise_draft: Optional[AiExerciseDraft] = None
    workout_day_draft: Optional[AiWorkoutDayDraft] = None
    program_draft: Optional[AiProgramDraft] = None
    session_draft: Optional[AiSessionDraft] = None


class AiWorkspaceRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=3000)
    model: Optional[AiModelName] = None
    today: Optional[date] = None
    current_drafts: Optional[List[AiWorkspaceDraftItem]] = None


class AiWorkspaceResponse(BaseModel):
    answer_text: str
    model_used: str
    items: List[AiWorkspaceDraftItem] = []


class AiGenerateExerciseMediaRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    description: Optional[str] = None
    details: Optional[str] = None
    primary_muscles: List[str] = []
    mode: Literal["gif_2x2", "video_omni"] = "gif_2x2"
    duration_sec: int = Field(default=4, ge=3, le=8)


class SessionFromDraftExerciseInput(BaseModel):
    exercise_id: Optional[int] = None
    new_exercise: Optional[ExerciseCreate] = None
    note: Optional[str] = None
    sets: List[AiSessionSetDraft] = []


class SessionFromDraftCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=150)
    description: Optional[str] = None
    planned_date: date
    rest_duration_seconds: int = Field(default=90, ge=10, le=600)
    assign_to_student_id: Optional[int] = None
    source_workout_day_id: Optional[int] = None
    notify_student: bool = False
    client_today: Optional[date] = None
    exercises: List[SessionFromDraftExerciseInput] = []


class WorkoutDayFromDraftExerciseInput(BaseModel):
    exercise_id: int
    note: Optional[str] = None
    sets: List[AiSessionSetDraft] = []


class WorkoutDayFromDraftCreate(BaseModel):
    workout_day_id: Optional[int] = None
    title: str = Field(..., min_length=1, max_length=150)
    description: Optional[str] = None
    exercises: List[WorkoutDayFromDraftExerciseInput] = []


class ProgramDayFromDraftInput(BaseModel):
    temp_id: Optional[str] = None
    day_id: Optional[int] = None
    title: str = Field(..., min_length=1, max_length=150)
    description: Optional[str] = None
    exercises: List[WorkoutDayFromDraftExerciseInput] = []


class ProgramFromDraftCreate(BaseModel):
    program_id: Optional[int] = None
    title: str = Field(..., min_length=1, max_length=150)
    description: Optional[str] = None
    assigned_student_id: Optional[int] = None
    days: List[ProgramDayFromDraftInput] = []


class ProgramFromDraftResponse(BaseModel):
    program: WorkoutProgramResponse
    day_id_map: dict[str, int] = {}
