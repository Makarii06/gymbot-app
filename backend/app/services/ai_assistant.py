import asyncio
import base64
import json
from datetime import date
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException
from sqlalchemy import and_, desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.models import (
    Exercise,
    ExerciseMuscle,
    MuscleGroup,
    SessionExercise,
    Tag,
    TrainerRelationship,
    TrainingSession,
    User,
    UserTag,
    WorkoutDay,
    WorkoutExercise,
    WorkoutProgram,
)
from app.schemas import (
    AiCommandResponse,
    AiExerciseDraft,
    AiExerciseDraftMuscle,
    AiProgramDraft,
    AiSessionDraft,
    AiSessionExerciseDraft,
    AiSessionSetDraft,
    AiTemplateExerciseDraft,
    AiWorkoutDayDraft,
    AiWorkspaceDraftItem,
    AiWorkspaceResponse,
    ExerciseResponse,
    MuscleGroupResponse,
    TagResponse,
)
from app.services.exercises import (
    DEFAULT_ROLE_WEIGHTS,
    build_exercise_dict,
    exercise_detail_query,
    get_personal_notes_map,
    get_saved_source_ids,
)
from app.services.sessions import get_last_sets_map

MAX_TOOL_TURNS = 8
MAX_CUSTOM_VOCAB = 150

BASE_FITNESS_VOCAB: list[str] = [
    "RPE",
    "суперсет",
    "дропсет",
    "гіперекстензія",
    "румунська тяга",
    "болгарські випади",
    "розминка",
    "жим лежачи",
    "присідання",
    "станова тяга",
    "підтягування",
    "тяга верхнього блоку",
    "махи гантелями",
    "планка",
    "віджимання",
    "біцепс",
    "трицепс",
    "квадрицепс",
    "сідниці",
]

UK_WEEKDAYS = [
    "понеділок",
    "вівторок",
    "середа",
    "четвер",
    "п'ятниця",
    "субота",
    "неділя",
]

ALLOWED_AUDIO_MIMES = {
    "audio/webm",
    "audio/ogg",
    "audio/mp4",
    "audio/mpeg",
    "audio/wav",
    "audio/flac",
    "audio/aac",
}

MIME_ALIASES = {
    "audio/x-m4a": "audio/mp4",
    "audio/m4a": "audio/mp4",
    "audio/x-wav": "audio/wav",
    "audio/wave": "audio/wav",
    "audio/mp3": "audio/mpeg",
    "video/webm": "audio/webm",
    "audio/opus": "audio/ogg",
}

VALID_ROLES = {"primary", "secondary", "stabilizer"}


def _normalize_audio_mime(raw_mime: str) -> str:
    base = (raw_mime or "").split(";")[0].strip().lower()
    base = MIME_ALIASES.get(base, base)
    if not base:
        return "audio/webm"
    if base in ALLOWED_AUDIO_MIMES or base.startswith("audio/"):
        return base
    raise HTTPException(
        status_code=400,
        detail=f"Непідтримуваний формат аудіо: {raw_mime}",
    )


def _safe_decimal(val: Any, min_v: Optional[Decimal] = None, max_v: Optional[Decimal] = None) -> Optional[Decimal]:
    if val is None or val == "":
        return None
    try:
        d = Decimal(str(val).replace(",", "."))
    except (InvalidOperation, ValueError, TypeError):
        return None
    if not d.is_finite():
        return None
    if min_v is not None and d < min_v:
        d = min_v
    if max_v is not None and d > max_v:
        d = max_v
    return d


def _safe_int(val: Any, min_v: Optional[int] = None, max_v: Optional[int] = None) -> Optional[int]:
    if val is None or val == "":
        return None
    try:
        if isinstance(val, bool):
            return None
        n = int(round(float(str(val).replace(",", "."))))
    except (ValueError, TypeError):
        return None
    if min_v is not None and n < min_v:
        n = min_v
    if max_v is not None and n > max_v:
        n = max_v
    return n


def _create_genai_client(api_version: Optional[str] = None):
    if not settings.GEMINI_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="GEMINI_API_KEY не налаштовано на сервері",
        )
    try:
        from google import genai
    except ImportError as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Бібліотека google-genai не встановлена: {exc}",
        )
    if api_version:
        return genai.Client(
            api_key=settings.GEMINI_API_KEY,
            http_options={"api_version": api_version},
        )
    return genai.Client(api_key=settings.GEMINI_API_KEY)


async def _build_custom_vocabulary(db: AsyncSession, current_user: User) -> List[str]:
    terms: List[str] = []
    seen: set[str] = set()

    def _add(raw: Optional[str]) -> None:
        if not raw or len(terms) >= MAX_CUSTOM_VOCAB:
            return
        clean = " ".join(str(raw).split())[:60].strip()
        key = clean.lower()
        if clean and key not in seen:
            seen.add(key)
            terms.append(clean)

    for term in BASE_FITNESS_VOCAB:
        _add(term)

    if current_user.is_trainer:
        st_res = await db.execute(
            select(User.full_name, User.username)
            .join(TrainerRelationship, TrainerRelationship.student_id == User.id)
            .where(
                TrainerRelationship.trainer_id == current_user.id,
                TrainerRelationship.status == "ACTIVE",
            )
            .limit(40)
        )
        for full_name, username in st_res.all():
            _add(full_name)
            _add(username)

    ex_res = await db.execute(
        select(Exercise.name)
        .where(
            Exercise.archived_at.is_(None),
            (Exercise.owner_id == current_user.id) | (Exercise.is_system == True),
        )
        .order_by(Exercise.is_system.asc(), desc(Exercise.created_at))
        .limit(100)
    )
    for (ex_name,) in ex_res.all():
        _add(ex_name)

    return terms


async def transcribe_audio(
    db: AsyncSession,
    current_user: User,
    audio_bytes: bytes,
    mime_type: str,
    *,
    client_override: Any = None,
) -> str:
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Порожній аудіофайл")

    norm_mime = _normalize_audio_mime(mime_type)
    custom_vocab = await _build_custom_vocabulary(db, current_user)
    client = client_override if client_override is not None else _create_genai_client(api_version="v1beta")
    audio_b64 = base64.b64encode(audio_bytes).decode("utf-8")

    def _call():
        return client.interactions.create(
            model=settings.GEMINI_TRANSCRIBE_MODEL,
            input=[
                {
                    "type": "audio",
                    "data": audio_b64,
                    "mime_type": norm_mime,
                }
            ],
            generation_config={
                "transcription_config": {
                    "mode": "smart",
                    "custom_vocabulary": custom_vocab,
                }
            },
        )

    try:
        interaction = await asyncio.to_thread(_call)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Помилка розпізнавання голосу: {exc}")

    return (getattr(interaction, "output_text", None) or "").strip()


# ==========================================
# ДОПОМІЖНІ ФУНКЦІЇ ДЛЯ ДОВІДНИКІВ ТА ЧЕРНЕТОК
# ==========================================
async def _get_leaf_muscles(db: AsyncSession) -> List[MuscleGroup]:
    res = await db.execute(select(MuscleGroup).order_by(MuscleGroup.id))
    all_groups = res.scalars().all()
    parent_ids = {g.parent_group_id for g in all_groups if g.parent_group_id is not None}
    return [g for g in all_groups if g.id not in parent_ids]


async def _get_accessible_tags(db: AsyncSession, current_user: User) -> List[Tag]:
    res = await db.execute(
        select(Tag)
        .outerjoin(UserTag, and_(UserTag.tag_id == Tag.id, UserTag.user_id == current_user.id))
        .where((Tag.is_system == True) | (UserTag.user_id == current_user.id))
        .order_by(Tag.is_system.desc(), Tag.name.asc())
    )
    return list(res.scalars().unique().all())


async def _get_active_relationship(
    db: AsyncSession, trainer_id: int, student_id: int
) -> Optional[TrainerRelationship]:
    res = await db.execute(
        select(TrainerRelationship).where(
            and_(
                TrainerRelationship.trainer_id == trainer_id,
                TrainerRelationship.student_id == student_id,
                TrainerRelationship.status == "ACTIVE",
            )
        )
    )
    return res.scalar_one_or_none()


async def _build_exercise_draft(
    db: AsyncSession,
    current_user: User,
    raw: Dict[str, Any],
    leaf_by_slug: Optional[Dict[str, MuscleGroup]] = None,
    accessible_tags: Optional[List[Tag]] = None,
) -> AiExerciseDraft:
    if leaf_by_slug is None:
        leaves = await _get_leaf_muscles(db)
        leaf_by_slug = {g.slug: g for g in leaves}
    if accessible_tags is None:
        accessible_tags = await _get_accessible_tags(db, current_user)

    name = str(raw.get("name") or "").strip()[:100] or "Нова вправа"
    tt = "duration" if str(raw.get("tracking_type") or "").strip().lower() == "duration" else "reps"
    description = str(raw.get("description")).strip() if raw.get("description") else None
    details = str(raw.get("details")).strip() if raw.get("details") else None
    personal_note = str(raw.get("personal_note")).strip() if raw.get("personal_note") else None

    # М'язи: дедуплікація по muscle_group_id, залишаємо найвищий коефіцієнт
    muscles_map: Dict[int, AiExerciseDraftMuscle] = {}
    raw_muscles = raw.get("muscles") if isinstance(raw.get("muscles"), list) else []
    for item in raw_muscles:
        if not isinstance(item, dict):
            continue
        slug = str(item.get("slug") or "").strip()
        mg = leaf_by_slug.get(slug)
        if not mg:
            continue
        role_raw = str(item.get("role") or "primary").strip().lower()
        role = role_raw if role_raw in VALID_ROLES else "primary"
        w = _safe_decimal(item.get("activation_weight"), Decimal("0.05"), Decimal("1.00"))
        if w is None:
            w = DEFAULT_ROLE_WEIGHTS[role]
        w = w.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        existing = muscles_map.get(mg.id)
        if existing is None or w > existing.activation_weight:
            muscles_map[mg.id] = AiExerciseDraftMuscle(
                muscle_group_id=mg.id,
                role=role,  # type: ignore[arg-type]
                activation_weight=w,
                muscle_group=MuscleGroupResponse.model_validate(mg),
            )

    # Теги: знаходимо існуючі без регістру + лишаємо унікальні назви
    tag_by_lower = {t.name.lower(): t for t in accessible_tags}
    clean_tag_names: List[str] = []
    matched_tags: List[TagResponse] = []
    seen_tags: set[str] = set()
    raw_tags = raw.get("tag_names") if isinstance(raw.get("tag_names"), list) else []
    for t_raw in raw_tags:
        t_clean = str(t_raw or "").strip()[:40]
        t_low = t_clean.lower()
        if not t_clean or t_low in seen_tags:
            continue
        seen_tags.add(t_low)
        matched = tag_by_lower.get(t_low)
        if matched:
            clean_tag_names.append(matched.name)
            matched_tags.append(TagResponse.model_validate(matched))
        else:
            clean_tag_names.append(t_clean)

    return AiExerciseDraft(
        name=name,
        description=description,
        details=details,
        tracking_type=tt,  # type: ignore[arg-type]
        muscles=list(muscles_map.values()),
        tag_names=clean_tag_names,
        tags=matched_tags,
        personal_note=personal_note,
    )


def _normalize_set_draft(raw: Dict[str, Any]) -> AiSessionSetDraft:
    reps = _safe_int(raw.get("planned_reps"), 0, 10000)
    reps_max = _safe_int(raw.get("planned_reps_max"), 0, 10000)
    if reps is not None and reps_max is not None and reps_max <= reps:
        reps_max = None
    weight = _safe_decimal(raw.get("planned_weight"), Decimal("0"), Decimal("2000"))
    if weight is not None:
        weight = weight.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    dur = _safe_int(raw.get("planned_duration_sec"), 0, 86400)
    rpe = _safe_decimal(raw.get("planned_rpe"), Decimal("1"), Decimal("10"))
    if rpe is not None:
        rpe = rpe.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    return AiSessionSetDraft(
        planned_reps=reps,
        planned_reps_max=reps_max,
        planned_weight=weight,
        planned_duration_sec=dur,
        planned_rpe=rpe,
        is_warmup=bool(raw.get("is_warmup", False)),
    )


# ==========================================
# READ-ONLY ІНСТРУМЕНТИ
# ==========================================
async def _tool_list_muscle_groups(db: AsyncSession) -> List[Dict[str, Any]]:
    leaves = await _get_leaf_muscles(db)
    return [
        {
            "slug": g.slug,
            "name": g.name,
            "body_region": g.body_region,
            "view_side": g.view_side,
        }
        for g in leaves
    ]


async def _tool_list_tags(db: AsyncSession, current_user: User) -> List[str]:
    tags = await _get_accessible_tags(db, current_user)
    return [t.name for t in tags]


async def _tool_search_exercises(
    db: AsyncSession, current_user: User, query: Optional[str] = None
) -> List[Dict[str, Any]]:
    res = await db.execute(
        select(Exercise)
        .options(selectinload(Exercise.muscles).selectinload(ExerciseMuscle.muscle_group))
        .where(
            Exercise.archived_at.is_(None),
            (Exercise.owner_id == current_user.id) | (Exercise.is_system == True),
        )
        .order_by(Exercise.is_system.asc(), Exercise.name.asc())
    )
    exercises = list(res.scalars().unique().all())

    q = (query or "").strip().lower()
    if q:
        matched = [
            ex
            for ex in exercises
            if q in (ex.name or "").lower() or q in (ex.description or "").lower()
        ]
        # Fallback на топ-80, щоб модель могла зматчити синоніми або помилку наголосу/відмінка
        chosen = matched if matched else exercises[:80]
    else:
        chosen = exercises[:120]

    result: List[Dict[str, Any]] = []
    for ex in chosen:
        primary_muscles = [
            em.muscle_group.name
            for em in ex.muscles
            if em.role == "primary" and em.muscle_group is not None
        ]
        result.append(
            {
                "id": ex.id,
                "name": ex.name,
                "tracking_type": ex.tracking_type,
                "primary_muscles": primary_muscles,
            }
        )
    return result


async def _tool_list_my_programs_and_templates(
    db: AsyncSession, current_user: User
) -> Dict[str, Any]:
    prog_res = await db.execute(
        select(WorkoutProgram)
        .options(selectinload(WorkoutProgram.days))
        .where(WorkoutProgram.owner_id == current_user.id)
        .order_by(desc(WorkoutProgram.created_at), desc(WorkoutProgram.id))
    )
    programs = list(prog_res.scalars().unique().all())

    tpl_res = await db.execute(
        select(WorkoutDay)
        .where(WorkoutDay.owner_id == current_user.id, WorkoutDay.program_id.is_(None))
        .order_by(desc(WorkoutDay.created_at), desc(WorkoutDay.id))
    )
    templates = list(tpl_res.scalars().all())

    return {
        "programs": [
            {
                "id": p.id,
                "title": p.title,
                "assigned_student_id": p.assigned_student_id,
                "days": [
                    {"day_id": d.id, "title": d.title, "position": d.position}
                    for d in sorted(p.days, key=lambda x: (x.position or 0, x.id))
                ],
            }
            for p in programs
        ],
        "templates": [{"day_id": t.id, "title": t.title} for t in templates],
    }


async def _tool_get_workout_day_details(
    db: AsyncSession, current_user: User, workout_day_id: Optional[int]
) -> Dict[str, Any]:
    if not workout_day_id:
        return {"error": "Не вказано workout_day_id"}
    res = await db.execute(
        select(WorkoutDay)
        .where(WorkoutDay.id == workout_day_id, WorkoutDay.owner_id == current_user.id)
        .options(
            selectinload(WorkoutDay.exercises).selectinload(WorkoutExercise.sets),
            selectinload(WorkoutDay.exercises).selectinload(WorkoutExercise.exercise),
        )
    )
    day = res.scalars().unique().one_or_none()
    if not day:
        return {"error": "Шаблон/день програми не знайдено або немає доступу"}

    exercises_out = []
    for we in sorted(day.exercises, key=lambda x: (x.position, x.id)):
        exercises_out.append(
            {
                "exercise_id": we.exercise_id,
                "exercise_name": we.exercise.name if we.exercise else None,
                "tracking_type": we.exercise.tracking_type if we.exercise else "reps",
                "note": we.note,
                "sets": [
                    {
                        "position": st.position,
                        "target_reps": st.target_reps,
                        "target_reps_max": st.target_reps_max,
                        "target_weight": float(st.target_weight) if st.target_weight is not None else None,
                        "target_duration_sec": st.target_duration_sec,
                        "target_rpe": float(st.target_rpe) if st.target_rpe is not None else None,
                        "is_warmup": st.is_warmup,
                    }
                    for st in sorted(we.sets, key=lambda x: (x.position, x.id))
                ],
            }
        )
    return {
        "day_id": day.id,
        "program_id": day.program_id,
        "title": day.title,
        "description": day.description,
        "exercises": exercises_out,
    }


async def _fetch_recent_sessions_summary(
    db: AsyncSession,
    owner_id: int,
    *,
    limit: int = 5,
    min_date: Optional[date] = None,
    include_feedback: bool = True,
) -> List[Dict[str, Any]]:
    safe_limit = max(1, min(5, limit))
    query = (
        select(TrainingSession)
        .options(
            selectinload(TrainingSession.exercises).selectinload(SessionExercise.sets),
            selectinload(TrainingSession.exercises).selectinload(SessionExercise.exercise),
        )
        .where(TrainingSession.owner_id == owner_id)
        .order_by(desc(TrainingSession.planned_date), desc(TrainingSession.id))
        .limit(safe_limit)
    )
    if min_date is not None:
        query = query.where(TrainingSession.planned_date >= min_date)

    res = await db.execute(query)
    sessions = list(res.scalars().unique().all())
    out: List[Dict[str, Any]] = []
    for s in sessions:
        entry: Dict[str, Any] = {
            "session_id": s.id,
            "title": s.title,
            "planned_date": s.planned_date.isoformat(),
            "status": s.status,
            "source_workout_day_id": s.source_workout_day_id,
            "exercises": [
                {
                    "exercise_id": se.exercise_id,
                    "exercise_name": se.exercise.name if se.exercise else None,
                    "note": se.note,
                    "sets": [
                        {
                            "position": st.position,
                            "planned_reps": st.planned_reps,
                            "planned_reps_max": st.planned_reps_max,
                            "planned_weight": float(st.planned_weight) if st.planned_weight is not None else None,
                            "planned_duration_sec": st.planned_duration_sec,
                            "planned_rpe": float(st.planned_rpe) if st.planned_rpe is not None else None,
                            "actual_reps": st.actual_reps,
                            "actual_weight": float(st.actual_weight) if st.actual_weight is not None else None,
                            "actual_duration_sec": st.actual_duration_sec,
                            "actual_rpe": float(st.actual_rpe) if st.actual_rpe is not None else None,
                            "completed": st.completed,
                            "is_warmup": st.is_warmup,
                            "is_extra": st.is_extra,
                        }
                        for st in sorted(se.sets, key=lambda x: (x.position, x.id))
                    ],
                }
                for se in sorted(s.exercises, key=lambda x: (x.position, x.id))
            ],
        }
        if include_feedback:
            entry["student_feedback_rating"] = s.student_feedback_rating
            entry["student_feedback_comment"] = s.student_feedback_comment
        out.append(entry)
    return out


async def _tool_get_recent_sessions(
    db: AsyncSession,
    current_user: User,
    student_id: Optional[int] = None,
    limit: int = 5,
) -> Dict[str, Any]:
    if student_id is None or student_id == current_user.id:
        sessions = await _fetch_recent_sessions_summary(
            db, current_user.id, limit=limit, min_date=None
        )
        return {"owner": "self", "sessions": sessions}

    if not current_user.is_trainer:
        return {"error": "Немає прав на перегляд сесій інших користувачів"}

    rel = await _get_active_relationship(db, current_user.id, student_id)
    if not rel:
        return {"error": "Це не ваш активний учень"}

    sessions = await _fetch_recent_sessions_summary(
        db,
        student_id,
        limit=limit,
        min_date=rel.can_view_history_after,
    )
    return {"owner": "student", "student_id": student_id, "sessions": sessions}


async def _tool_list_my_students(db: AsyncSession, current_user: User) -> Dict[str, Any]:
    if not current_user.is_trainer:
        return {"error": "Інструмент доступний лише тренерам"}
    res = await db.execute(
        select(TrainerRelationship, User)
        .join(User, User.id == TrainerRelationship.student_id)
        .where(
            TrainerRelationship.trainer_id == current_user.id,
            TrainerRelationship.status == "ACTIVE",
        )
        .order_by(User.full_name.asc(), User.id.asc())
    )
    students = []
    for rel, user in res.all():
        students.append(
            {
                "student_id": user.id,
                "full_name": user.full_name or user.username or f"Учень #{user.id}",
                "username": user.username,
                "trainer_note": rel.trainer_note,
            }
        )
    return {"students": students}


async def _tool_get_student_planning_context(
    db: AsyncSession, current_user: User, student_id: Optional[int]
) -> Dict[str, Any]:
    if not current_user.is_trainer:
        return {"error": "Інструмент доступний лише тренерам"}
    if not student_id:
        return {"error": "Не вказано student_id"}

    rel = await _get_active_relationship(db, current_user.id, student_id)
    if not rel:
        return {"error": "Це не ваш активний учень"}

    st_res = await db.execute(select(User).where(User.id == student_id))
    student_user = st_res.scalar_one_or_none()
    if not student_user:
        return {"error": "Учня не знайдено"}

    prog_res = await db.execute(
        select(WorkoutProgram)
        .options(selectinload(WorkoutProgram.days))
        .where(
            WorkoutProgram.owner_id == current_user.id,
            WorkoutProgram.assigned_student_id == student_id,
        )
        .order_by(desc(WorkoutProgram.created_at), desc(WorkoutProgram.id))
    )
    programs = list(prog_res.scalars().unique().all())

    # Логіка рекомендованого наступного дня (як у /api/coaching/students/{id}/next-program-day)
    next_program_day: Dict[str, Any] = {
        "program_id": None,
        "next_day_id": None,
        "last_day_id": None,
        "last_session_date": None,
    }
    if programs and programs[0].days:
        latest_prog = programs[0]
        ordered_days = sorted(latest_prog.days, key=lambda d: (d.position or 0, d.id))
        day_ids = [d.id for d in ordered_days]
        last_sess_res = await db.execute(
            select(TrainingSession)
            .where(
                TrainingSession.owner_id == student_id,
                TrainingSession.source_workout_day_id.in_(day_ids),
            )
            .order_by(desc(TrainingSession.planned_date), desc(TrainingSession.id))
            .limit(1)
        )
        last_sess = last_sess_res.scalar_one_or_none()
        if not last_sess or last_sess.source_workout_day_id not in day_ids:
            next_program_day = {
                "program_id": latest_prog.id,
                "next_day_id": ordered_days[0].id,
                "last_day_id": None,
                "last_session_date": None,
            }
        else:
            last_idx = day_ids.index(last_sess.source_workout_day_id)
            next_idx = (last_idx + 1) % len(day_ids)
            next_program_day = {
                "program_id": latest_prog.id,
                "next_day_id": day_ids[next_idx],
                "last_day_id": last_sess.source_workout_day_id,
                "last_session_date": last_sess.planned_date.isoformat(),
            }

    recent_sessions = await _fetch_recent_sessions_summary(
        db,
        student_id,
        limit=5,
        min_date=rel.can_view_history_after,
    )

    return {
        "student_id": student_user.id,
        "full_name": student_user.full_name or student_user.username or f"Учень #{student_user.id}",
        "trainer_note": rel.trainer_note,
        "assigned_programs": [
            {
                "id": p.id,
                "title": p.title,
                "days": [
                    {"day_id": d.id, "title": d.title, "position": d.position}
                    for d in sorted(p.days, key=lambda x: (x.position or 0, x.id))
                ],
            }
            for p in programs
        ],
        "next_program_day": next_program_day,
        "recent_sessions": recent_sessions,
    }


# ==========================================
# ТЕРМІНАЛЬНІ UI-ІНСТРУМЕНТИ (БЕЗ ЗАПИСУ В БД)
# ==========================================
async def _handle_open_exercise_form(
    db: AsyncSession, current_user: User, args: Dict[str, Any]
) -> AiCommandResponse:
    draft = await _build_exercise_draft(db, current_user, args)
    msg = str(args.get("assistant_message")).strip() if args.get("assistant_message") else None
    return AiCommandResponse(
        action="open_exercise_form",
        assistant_message=msg,
        exercise_draft=draft,
    )


async def _handle_open_session_planner(
    db: AsyncSession, current_user: User, args: Dict[str, Any], today_date: date
) -> AiCommandResponse:
    assign_student_id = _safe_int(args.get("assign_to_student_id"))
    assign_student_name: Optional[str] = None
    target_owner_id = current_user.id

    if assign_student_id is not None and assign_student_id != current_user.id:
        if not current_user.is_trainer:
            return AiCommandResponse(
                action="message",
                assistant_message="Призначати тренування іншим користувачам може лише тренер.",
            )
        rel = await _get_active_relationship(db, current_user.id, assign_student_id)
        if not rel:
            return AiCommandResponse(
                action="message",
                assistant_message="Не знайшов такого активного учня серед твоїх підопічних.",
            )
        st_res = await db.execute(select(User).where(User.id == assign_student_id))
        st_user = st_res.scalar_one_or_none()
        if not st_user:
            return AiCommandResponse(
                action="message",
                assistant_message="Не знайшов профіль учня.",
            )
        target_owner_id = assign_student_id
        assign_student_name = st_user.full_name or st_user.username or f"Учень #{st_user.id}"
    else:
        assign_student_id = None

    source_day_id = _safe_int(args.get("source_workout_day_id"))
    if source_day_id is not None:
        wd_res = await db.execute(
            select(WorkoutDay.id).where(
                WorkoutDay.id == source_day_id,
                WorkoutDay.owner_id == current_user.id,
            )
        )
        if wd_res.scalar_one_or_none() is None:
            source_day_id = None

    planned_date = today_date
    raw_date = str(args.get("planned_date") or "").strip()
    if raw_date:
        try:
            planned_date = date.fromisoformat(raw_date[:10])
        except ValueError:
            planned_date = today_date

    rest_sec = _safe_int(args.get("rest_duration_seconds"), 10, 600) or 90
    title = str(args.get("title") or "").strip()[:150] or "Нове тренування"
    description = str(args.get("description")).strip() if args.get("description") else None

    raw_exercises = args.get("exercises") if isinstance(args.get("exercises"), list) else []
    candidate_ids: List[int] = []
    for item in raw_exercises:
        if isinstance(item, dict):
            eid = _safe_int(item.get("exercise_id"))
            if eid is not None:
                candidate_ids.append(eid)

    ex_by_id: Dict[int, Exercise] = {}
    notes_map: Dict[int, str] = {}
    saved_ids: set[int] = set()
    last_sets_map: Dict[int, List[dict]] = {}

    if candidate_ids:
        ex_res = await db.execute(
            exercise_detail_query().where(
                Exercise.id.in_(set(candidate_ids)),
                Exercise.archived_at.is_(None),
                (Exercise.owner_id == current_user.id) | (Exercise.is_system == True),
            )
        )
        found = list(ex_res.scalars().unique().all())
        ex_by_id = {ex.id: ex for ex in found}
        found_ids = list(ex_by_id.keys())
        if found_ids:
            notes_map = await get_personal_notes_map(db, current_user.id, found_ids)
            saved_ids = await get_saved_source_ids(db, current_user.id)
            last_sets_map = await get_last_sets_map(
                db, target_owner_id, found_ids, exclude_session_id=-1
            )

    leaves = await _get_leaf_muscles(db)
    leaf_by_slug = {g.slug: g for g in leaves}
    accessible_tags = await _get_accessible_tags(db, current_user)

    draft_exercises: List[AiSessionExerciseDraft] = []
    for item in raw_exercises:
        if not isinstance(item, dict):
            continue
        eid = _safe_int(item.get("exercise_id"))
        raw_new = item.get("new_exercise")
        raw_sets = item.get("sets") if isinstance(item.get("sets"), list) else []
        norm_sets = [_normalize_set_draft(s) for s in raw_sets if isinstance(s, dict)]
        note = str(item.get("note")).strip() if item.get("note") else None

        if eid is not None and eid in ex_by_id:
            ex_dict = build_exercise_dict(ex_by_id[eid], notes_map, saved_ids)
            draft_exercises.append(
                AiSessionExerciseDraft(
                    exercise_id=eid,
                    exercise=ExerciseResponse.model_validate(ex_dict),
                    note=note,
                    sets=norm_sets,
                    last_sets=last_sets_map.get(eid, []),
                )
            )
        elif isinstance(raw_new, dict) and str(raw_new.get("name") or "").strip():
            new_ex_draft = await _build_exercise_draft(
                db, current_user, raw_new, leaf_by_slug, accessible_tags
            )
            draft_exercises.append(
                AiSessionExerciseDraft(
                    new_exercise=new_ex_draft,
                    note=note,
                    sets=norm_sets,
                    last_sets=[],
                )
            )

    msg = str(args.get("assistant_message")).strip() if args.get("assistant_message") else None
    return AiCommandResponse(
        action="open_session_planner",
        assistant_message=msg,
        session_draft=AiSessionDraft(
            title=title,
            description=description,
            planned_date=planned_date,
            rest_duration_seconds=rest_sec,
            assign_to_student_id=assign_student_id,
            assign_to_student_name=assign_student_name,
            source_workout_day_id=source_day_id,
            exercises=draft_exercises,
        ),
    )


# ==========================================
# ОПИСИ ІНСТРУМЕНТІВ ДЛЯ GEMINI
# ==========================================
def _build_tool_declarations(is_trainer: bool) -> List[Dict[str, Any]]:
    new_exercise_schema: Dict[str, Any] = {
        "type": "object",
        "properties": {
            "name": {"type": "string", "description": "Назва вправи українською"},
            "tracking_type": {
                "type": "string",
                "enum": ["reps", "duration"],
                "description": "'reps' для повторень, 'duration' для часу (планка, статичні утримання)",
            },
            "description": {"type": "string", "description": "Короткий опис вправи"},
            "details": {"type": "string", "description": "Техніка виконання та нюанси"},
            "muscles": {
                "type": "array",
                "description": "Залучені м'язи (виключно slug із list_muscle_groups)",
                "items": {
                    "type": "object",
                    "properties": {
                        "slug": {"type": "string"},
                        "role": {"type": "string", "enum": ["primary", "secondary", "stabilizer"]},
                        "activation_weight": {
                            "type": "number",
                            "description": "Від 0.05 до 1.00 (типово 1.0 / 0.5 / 0.25)",
                        },
                    },
                    "required": ["slug", "role"],
                },
            },
            "tag_names": {"type": "array", "items": {"type": "string"}},
            "personal_note": {"type": "string"},
        },
        "required": ["name", "tracking_type", "muscles"],
    }

    tools: List[Dict[str, Any]] = [
        {
            "type": "function",
            "name": "list_muscle_groups",
            "description": "Повертає всі 31 листкові групи м'язів (slug, name, body_region, view_side). Обов'язково викликати перед створенням вправи.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "type": "function",
            "name": "list_tags",
            "description": "Повертає доступні системні та користувацькі теги вправ.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "type": "function",
            "name": "search_exercises",
            "description": "Шукає існуючі вправи користувача та системні вправи (id, name, tracking_type, primary_muscles). Використовуй, щоб уникнути дублікатів.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Ключове слово для пошуку (необов'язково)"},
                },
            },
        },
        {
            "type": "function",
            "name": "list_my_programs_and_templates",
            "description": "Повертає програми поточного користувача з днями та окремі шаблони тренувань.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "type": "function",
            "name": "get_workout_day_details",
            "description": "Повертає детальний склад дня програми або шаблону (усі вправи та їх підходи/ваги/повтори/RPE).",
            "parameters": {
                "type": "object",
                "properties": {
                    "workout_day_id": {"type": "integer"},
                },
                "required": ["workout_day_id"],
            },
        },
        {
            "type": "function",
            "name": "get_recent_sessions",
            "description": "Повертає останні 1..5 тренувань (власних або учня, якщо є права тренера) із плановими й фактичними підходами.",
            "parameters": {
                "type": "object",
                "properties": {
                    "student_id": {"type": "integer", "description": "ID учня або не передавати для себе"},
                    "limit": {"type": "integer", "description": "Кількість сесій (1..5)"},
                },
            },
        },
    ]

    if is_trainer:
        tools.extend(
            [
                {
                    "type": "function",
                    "name": "list_my_students",
                    "description": "Повертає список активних учнів тренера (student_id, full_name, username, trainer_note).",
                    "parameters": {"type": "object", "properties": {}},
                },
                {
                    "type": "function",
                    "name": "get_student_planning_context",
                    "description": "Повертає контекст учня для планування: trainer_note, персональні програми, рекомендований наступний день програми та останні 5 сесій з фідбеком.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "student_id": {"type": "integer"},
                        },
                        "required": ["student_id"],
                    },
                },
            ]
        )

    tools.extend(
        [
            {
                "type": "function",
                "name": "open_exercise_form",
                "description": "Відкриває форму створення нової вправи з уже заповненими полями. Нічого не записує в БД.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        **new_exercise_schema["properties"],
                        "assistant_message": {
                            "type": "string",
                            "description": "1 коротке речення українською для користувача",
                        },
                    },
                    "required": new_exercise_schema["required"],
                },
            },
            {
                "type": "function",
                "name": "open_session_planner",
                "description": "Відкриває вікно планування тренування (для себе або учня) з передзаповненими вправами та підходами. Нічого не записує в БД.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "title": {"type": "string", "description": "Назва тренування"},
                        "description": {"type": "string"},
                        "planned_date": {"type": "string", "description": "Дата YYYY-MM-DD"},
                        "rest_duration_seconds": {"type": "integer", "description": "Відпочинок у секундах (10..600)"},
                        "assign_to_student_id": {"type": "integer", "description": "ID учня, якщо тренер планує учню"},
                        "source_workout_day_id": {"type": "integer", "description": "ID дня програми/шаблону, якщо взято за основу"},
                        "exercises": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "exercise_id": {"type": "integer", "description": "ID існуючої вправи"},
                                    "new_exercise": new_exercise_schema,
                                    "note": {"type": "string"},
                                    "sets": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "planned_reps": {"type": "integer"},
                                                "planned_reps_max": {"type": "integer"},
                                                "planned_weight": {"type": "number"},
                                                "planned_duration_sec": {"type": "integer"},
                                                "planned_rpe": {"type": "number"},
                                                "is_warmup": {"type": "boolean"},
                                            },
                                        },
                                    },
                                },
                            },
                        },
                        "assistant_message": {
                            "type": "string",
                            "description": "1 коротке речення українською для користувача",
                        },
                    },
                    "required": ["title", "planned_date", "exercises"],
                },
            },
        ]
    )
    return tools


def _build_system_instruction(current_user: User, today_date: date) -> str:
    weekday = UK_WEEKDAYS[today_date.weekday()]
    role_text = "Тренер (може планувати тренування собі й активним учням)" if current_user.is_trainer else "Атлет (планує тренування для себе)"
    user_name = current_user.full_name or current_user.username or "Користувач"

    return (
        f"Ти — ШІ-помічник додатку GymBot. Сьогодні {today_date.isoformat()} ({weekday}).\n"
        f"Користувач: {user_name}. Роль: {role_text}.\n"
        "Твоє завдання — за один запит підготувати передзаповнену форму через один із термінальних інструментів: "
        "`open_exercise_form` або `open_session_planner`. Ти НЕ записуєш дані в базу напряму.\n"
        "Правила:\n"
        "1. Перед `open_exercise_form` завжди виклич `list_muscle_groups` (і за потреби `list_tags`). "
        "Використовуй тільки реальні slug листкових м'язів.\n"
        "2. Перед `open_session_planner` завжди перевіряй існуючі вправи через `search_exercises` або "
        "`get_workout_day_details`, щоб використовувати `exercise_id` і не створювати дублікатів. "
        "`new_exercise` передавай лише якщо такої вправи точно немає (і тоді спочатку виклич `list_muscle_groups`).\n"
        "3. Якщо користувач згадує учня — спочатку виклич `list_my_students`. Якщо збігів 0 або більше 1 — "
        "не вгадуй, а коротко перепитай текстом українською. Для одного знайденого учня виклич "
        "`get_student_planning_context(student_id)`.\n"
        "4. Якщо потрібно взяти тренування з програми/шаблону або змінити вагу/повтори відносно минулого — "
        "обов'язково виклич `get_workout_day_details` та/або `get_recent_sessions`, точно порахуй нові значення.\n"
        "5. Якщо дату не вказано — використовуй сьогоднішню дату.\n"
        "6. Завжди відповідай українською мовою. У `assistant_message` пиши 1 коротке, чітке речення."
    )


async def _dispatch_read_tool(
    db: AsyncSession, current_user: User, name: str, args: Dict[str, Any]
) -> Any:
    if name == "list_muscle_groups":
        return await _tool_list_muscle_groups(db)
    if name == "list_tags":
        return await _tool_list_tags(db, current_user)
    if name == "search_exercises":
        return await _tool_search_exercises(db, current_user, args.get("query"))
    if name == "list_my_programs_and_templates":
        return await _tool_list_my_programs_and_templates(db, current_user)
    if name == "get_workout_day_details":
        return await _tool_get_workout_day_details(db, current_user, _safe_int(args.get("workout_day_id")))
    if name == "get_recent_sessions":
        return await _tool_get_recent_sessions(
            db,
            current_user,
            student_id=_safe_int(args.get("student_id")),
            limit=_safe_int(args.get("limit")) or 5,
        )
    if name == "list_my_students":
        return await _tool_list_my_students(db, current_user)
    if name == "get_student_planning_context":
        return await _tool_get_student_planning_context(
            db, current_user, _safe_int(args.get("student_id"))
        )
    return {"error": f"Невідомий інструмент: {name}"}


async def run_ai_command(
    db: AsyncSession,
    current_user: User,
    text: str,
    *,
    today: Optional[date] = None,
    client_override: Any = None,
) -> AiCommandResponse:
    prompt_text = (text or "").strip()
    if not prompt_text:
        return AiCommandResponse(action="message", assistant_message="Введи або надиктуй запит.")

    today_date = today or date.today()
    client = client_override if client_override is not None else _create_genai_client()
    tools = _build_tool_declarations(current_user.is_trainer)
    system_instruction = _build_system_instruction(current_user, today_date)

    current_input: Any = prompt_text
    previous_id: Optional[str] = None
    last_interaction: Any = None

    for _ in range(MAX_TOOL_TURNS):
        def _call(inp=current_input, prev_id=previous_id):
            kwargs: Dict[str, Any] = {
                "model": settings.GEMINI_MODEL,
                "input": inp,
                "tools": tools,
                "system_instruction": system_instruction,
            }
            if prev_id is not None:
                kwargs["previous_interaction_id"] = prev_id
            return client.interactions.create(**kwargs)

        try:
            interaction = await asyncio.to_thread(_call)
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Помилка запиту до ШІ: {exc}")

        last_interaction = interaction
        steps = list(getattr(interaction, "steps", None) or [])
        function_calls = [s for s in steps if getattr(s, "type", None) == "function_call"]

        if not function_calls:
            out_text = (getattr(interaction, "output_text", None) or "").strip()
            return AiCommandResponse(
                action="message",
                assistant_message=out_text or "Не вдалося підготувати дію. Спробуй уточнити запит.",
            )

        # Перевіряємо термінальні UI-інструменти (вони зупиняють цикл без запису в БД)
        for fc in function_calls:
            fc_name = getattr(fc, "name", "")
            fc_args = getattr(fc, "arguments", None) or {}
            if not isinstance(fc_args, dict):
                fc_args = {}
            if fc_name == "open_exercise_form":
                return await _handle_open_exercise_form(db, current_user, fc_args)
            if fc_name == "open_session_planner":
                return await _handle_open_session_planner(db, current_user, fc_args, today_date)

        # Послідовне виконання read-only інструментів (одна AsyncSession небезпечна для паралельного доступу)
        function_results: List[Dict[str, Any]] = []
        for fc in function_calls:
            fc_id = getattr(fc, "id", "")
            fc_name = getattr(fc, "name", "")
            fc_args = getattr(fc, "arguments", None) or {}
            if not isinstance(fc_args, dict):
                fc_args = {}
            result_data = await _dispatch_read_tool(db, current_user, fc_name, fc_args)
            function_results.append(
                {
                    "type": "function_result",
                    "name": fc_name,
                    "call_id": fc_id,
                    "result": [
                        {
                            "type": "text",
                            "text": json.dumps(result_data, ensure_ascii=False, default=str),
                        }
                    ],
                }
            )

        current_input = function_results
        previous_id = getattr(interaction, "id", None)

    fallback = (getattr(last_interaction, "output_text", None) or "").strip()
    return AiCommandResponse(
        action="message",
        assistant_message=fallback or "Запит занадто складний — спробуй сформулювати коротше або конкретніше.",
    )


# ==========================================
# v1.5: VIRTUAL DRAFT WORKSPACE AGENT
# ==========================================
ALLOWED_AI_MODELS = {"gemini-3.5-flash-lite", "gemini-helium"}
MAX_WORKSPACE_TURNS = 12
_KIND_ORDER = {
    "exercise_create": 0,
    "exercise_update": 1,
    "workout_day_create": 2,
    "workout_day_update": 3,
    "program_create": 4,
    "program_update": 5,
    "session_plan": 6,
}


def _clean_temp_id(raw: Any, fallback_prefix: str, drafts: Dict[str, Any]) -> str:
    val = str(raw or "").strip()
    if val.startswith("draft:"):
        val = val[6:]
    safe = "".join(ch for ch in val if ch.isalnum() or ch in "_-")[:40]
    if safe:
        return safe
    idx = 1
    while f"{fallback_prefix}_{idx}" in drafts:
        idx += 1
    return f"{fallback_prefix}_{idx}"


def _norm_draft_ref(raw: Any) -> Optional[str]:
    if not raw:
        return None
    s = str(raw).strip()
    if not s:
        return None
    return s if s.startswith("draft:") else f"draft:{s}"


def _ref_to_temp_id(ref: Optional[str]) -> Optional[str]:
    if not ref:
        return None
    s = ref.strip()
    if s.startswith("draft:"):
        return s[6:] or None
    return s or None


async def _tool_get_exercise_details(
    db: AsyncSession, current_user: User, exercise_id: Optional[int]
) -> Dict[str, Any]:
    if not exercise_id:
        return {"error": "Не вказано exercise_id"}
    res = await db.execute(
        exercise_detail_query().where(
            Exercise.id == exercise_id,
            Exercise.archived_at.is_(None),
            (Exercise.owner_id == current_user.id) | (Exercise.is_system == True),
        )
    )
    ex = res.scalars().unique().one_or_none()
    if not ex:
        return {"error": "Вправу не знайдено або немає доступу"}
    notes_map = await get_personal_notes_map(db, current_user.id, [ex.id])
    return {
        "id": ex.id,
        "name": ex.name,
        "is_system": ex.is_system,
        "can_edit": (not ex.is_system and ex.owner_id == current_user.id)
        or (ex.is_system and current_user.tg_id in settings.admin_tg_ids),
        "tracking_type": ex.tracking_type,
        "description": ex.description,
        "details": ex.details,
        "personal_note": notes_map.get(ex.id),
        "tags": [et.tag.name for et in ex.exercise_tags if et.tag is not None],
        "muscles": [
            {
                "slug": em.muscle_group.slug,
                "name": em.muscle_group.name,
                "role": em.role,
                "activation_weight": float(em.activation_weight),
            }
            for em in ex.muscles
            if em.muscle_group is not None
        ],
    }


async def _tool_get_program_details(
    db: AsyncSession, current_user: User, program_id: Optional[int]
) -> Dict[str, Any]:
    if not program_id:
        return {"error": "Не вказано program_id"}
    res = await db.execute(
        select(WorkoutProgram)
        .where(WorkoutProgram.id == program_id, WorkoutProgram.owner_id == current_user.id)
        .options(
            selectinload(WorkoutProgram.days)
            .selectinload(WorkoutDay.exercises)
            .selectinload(WorkoutExercise.sets),
            selectinload(WorkoutProgram.days)
            .selectinload(WorkoutDay.exercises)
            .selectinload(WorkoutExercise.exercise),
        )
    )
    prog = res.scalars().unique().one_or_none()
    if not prog:
        return {"error": "Програму не знайдено або немає доступу"}
    return {
        "program_id": prog.id,
        "title": prog.title,
        "description": prog.description,
        "assigned_student_id": prog.assigned_student_id,
        "days": [
            {
                "day_id": d.id,
                "position": d.position,
                "title": d.title,
                "description": d.description,
                "exercises": [
                    {
                        "exercise_id": we.exercise_id,
                        "exercise_name": we.exercise.name if we.exercise else None,
                        "note": we.note,
                        "sets": [
                            {
                                "position": st.position,
                                "target_reps": st.target_reps,
                                "target_reps_max": st.target_reps_max,
                                "target_weight": float(st.target_weight) if st.target_weight is not None else None,
                                "target_duration_sec": st.target_duration_sec,
                                "target_rpe": float(st.target_rpe) if st.target_rpe is not None else None,
                                "is_warmup": st.is_warmup,
                            }
                            for st in sorted(we.sets, key=lambda x: (x.position, x.id))
                        ],
                    }
                    for we in sorted(d.exercises, key=lambda x: (x.position, x.id))
                ],
            }
            for d in sorted(prog.days, key=lambda x: (x.position or 0, x.id))
        ],
    }


async def _tool_get_muscle_load_stats(
    db: AsyncSession,
    current_user: User,
    *,
    days: int = 7,
    student_id: Optional[int] = None,
    mode: str = "weighted",
) -> Dict[str, Any]:
    from app.api.stats import get_muscle_load

    safe_days = max(1, min(365, days))
    safe_mode = "primary_only" if mode == "primary_only" else "weighted"
    target_student = None if (student_id is None or student_id == current_user.id) else student_id
    if target_student is not None and not current_user.is_trainer:
        return {"error": "Немає прав переглядати статистику інших користувачів"}
    try:
        stats = await get_muscle_load(
            days=safe_days,
            student_id=target_student,
            mode=safe_mode,  # type: ignore[arg-type]
            group_by_parent=True,
            db=db,
            current_user=current_user,
        )
    except HTTPException as exc:
        return {"error": exc.detail}

    top_leaves = sorted(
        (
            {"slug": slug, "name": info.get("name"), "total": info.get("total", 0)}
            for slug, info in (stats.get("leaf_loads") or {}).items()
            if (info.get("total") or 0) > 0
        ),
        key=lambda x: -float(x["total"]),
    )[:10]

    return {
        "days": stats.get("days"),
        "mode": stats.get("mode"),
        "session_count": stats.get("session_count"),
        "total_working_sets": stats.get("total_working_sets"),
        "l1_groups": [
            {
                "name": g.get("name"),
                "slug": g.get("slug"),
                "total": g.get("total"),
                "primary": g.get("primary"),
                "secondary": g.get("secondary"),
                "stabilizer": g.get("stabilizer"),
            }
            for g in (stats.get("groups") or [])
        ],
        "top_leaves": top_leaves,
    }


async def _tool_get_exercise_history_stats(
    db: AsyncSession,
    current_user: User,
    *,
    exercise_id: Optional[int],
    student_id: Optional[int] = None,
) -> Dict[str, Any]:
    from app.api.stats import get_exercise_history

    if not exercise_id:
        return {"error": "Не вказано exercise_id"}
    target_student = None if (student_id is None or student_id == current_user.id) else student_id
    if target_student is not None and not current_user.is_trainer:
        return {"error": "Немає прав переглядати історію інших користувачів"}
    try:
        data = await get_exercise_history(
            exercise_id=exercise_id,
            student_id=target_student,
            limit=10,
            db=db,
            current_user=current_user,
        )
    except HTTPException as exc:
        return {"error": exc.detail}
    return data


async def _tool_get_planning_context(
    db: AsyncSession,
    current_user: User,
    target_student_id: Optional[int] = None,
) -> Dict[str, Any]:
    """Єдиний інструмент планування: повертає останні 5 тренувань (без фільтра can_view_history_after)
    та доступні програми/шаблони для цільового користувача (себе або активного учня)."""
    is_for_student = target_student_id is not None and target_student_id != current_user.id

    if not is_for_student:
        recent_sessions = await _fetch_recent_sessions_summary(
            db, current_user.id, limit=5, min_date=None
        )
        prog_res = await db.execute(
            select(WorkoutProgram)
            .options(selectinload(WorkoutProgram.days))
            .where(WorkoutProgram.owner_id == current_user.id)
            .order_by(desc(WorkoutProgram.created_at), desc(WorkoutProgram.id))
        )
        programs = list(prog_res.scalars().unique().all())
        tpl_res = await db.execute(
            select(WorkoutDay)
            .where(WorkoutDay.owner_id == current_user.id, WorkoutDay.program_id.is_(None))
            .order_by(desc(WorkoutDay.created_at), desc(WorkoutDay.id))
        )
        templates = list(tpl_res.scalars().all())
        return {
            "target": "self",
            "user_id": current_user.id,
            "full_name": current_user.full_name or current_user.username or f"Користувач #{current_user.id}",
            "recent_sessions": recent_sessions,
            "programs": [
                {
                    "id": p.id,
                    "title": p.title,
                    "assigned_student_id": p.assigned_student_id,
                    "days": [
                        {"day_id": d.id, "title": d.title, "position": d.position}
                        for d in sorted(p.days, key=lambda x: (x.position or 0, x.id))
                    ],
                }
                for p in programs
            ],
            "templates": [{"day_id": t.id, "title": t.title} for t in templates],
        }

    # Для учня — обов'язкова перевірка прав тренера
    if not current_user.is_trainer:
        return {"error": "Інструмент планування для учня доступний лише тренерам"}
    rel = await _get_active_relationship(db, current_user.id, target_student_id)
    if not rel:
        return {"error": "Це не ваш активний учень"}
    st_res = await db.execute(select(User).where(User.id == target_student_id))
    student_user = st_res.scalar_one_or_none()
    if not student_user:
        return {"error": "Учня не знайдено"}

    # За вимогою для планування підтягуємо останні 5 тренувань учня незалежно від can_view_history_after
    recent_sessions = await _fetch_recent_sessions_summary(
        db, target_student_id, limit=5, min_date=None
    )

    # Персональні програми учня + загальні програми тренера
    prog_res = await db.execute(
        select(WorkoutProgram)
        .options(selectinload(WorkoutProgram.days))
        .where(
            WorkoutProgram.owner_id == current_user.id,
            (WorkoutProgram.assigned_student_id == target_student_id)
            | (WorkoutProgram.assigned_student_id.is_(None)),
        )
        .order_by(desc(WorkoutProgram.created_at), desc(WorkoutProgram.id))
    )
    all_progs = list(prog_res.scalars().unique().all())
    assigned_progs = [p for p in all_progs if p.assigned_student_id == target_student_id]
    general_progs = [p for p in all_progs if p.assigned_student_id is None]

    # Наступний день із останньої персональної програми учня
    next_program_day: Dict[str, Any] = {
        "program_id": None,
        "next_day_id": None,
        "last_day_id": None,
        "last_session_date": None,
    }
    if assigned_progs and assigned_progs[0].days:
        latest_prog = assigned_progs[0]
        ordered_days = sorted(latest_prog.days, key=lambda d: (d.position or 0, d.id))
        day_ids = [d.id for d in ordered_days]
        last_sess_res = await db.execute(
            select(TrainingSession)
            .where(
                TrainingSession.owner_id == target_student_id,
                TrainingSession.source_workout_day_id.in_(day_ids),
            )
            .order_by(desc(TrainingSession.planned_date), desc(TrainingSession.id))
            .limit(1)
        )
        last_sess = last_sess_res.scalar_one_or_none()
        if not last_sess or last_sess.source_workout_day_id not in day_ids:
            next_program_day = {
                "program_id": latest_prog.id,
                "next_day_id": ordered_days[0].id,
                "last_day_id": None,
                "last_session_date": None,
            }
        else:
            last_idx = day_ids.index(last_sess.source_workout_day_id)
            next_idx = (last_idx + 1) % len(day_ids)
            next_program_day = {
                "program_id": latest_prog.id,
                "next_day_id": day_ids[next_idx],
                "last_day_id": last_sess.source_workout_day_id,
                "last_session_date": last_sess.planned_date.isoformat(),
            }

    tpl_res = await db.execute(
        select(WorkoutDay)
        .where(WorkoutDay.owner_id == current_user.id, WorkoutDay.program_id.is_(None))
        .order_by(desc(WorkoutDay.created_at), desc(WorkoutDay.id))
    )
    templates = list(tpl_res.scalars().all())

    return {
        "target": "student",
        "student_id": student_user.id,
        "full_name": student_user.full_name or student_user.username or f"Учень #{student_user.id}",
        "trainer_note": rel.trainer_note,
        "recent_sessions": recent_sessions,
        "assigned_programs": [
            {
                "id": p.id,
                "title": p.title,
                "days": [
                    {"day_id": d.id, "title": d.title, "position": d.position}
                    for d in sorted(p.days, key=lambda x: (x.position or 0, x.id))
                ],
            }
            for p in assigned_progs
        ],
        "next_program_day": next_program_day,
        "trainer_general_programs": [
            {
                "id": p.id,
                "title": p.title,
                "days": [
                    {"day_id": d.id, "title": d.title, "position": d.position}
                    for d in sorted(p.days, key=lambda x: (x.position or 0, x.id))
                ],
            }
            for p in general_progs
        ],
        "trainer_templates": [{"day_id": t.id, "title": t.title} for t in templates],
    }


async def _auto_promote_inline_exercise(
    db: AsyncSession,
    current_user: User,
    raw_new: Dict[str, Any],
    drafts: Dict[str, AiWorkspaceDraftItem],
    leaf_by_slug: Optional[Dict[str, MuscleGroup]] = None,
    accessible_tags: Optional[List[Tag]] = None,
) -> str:
    """Гарантує, що будь-яка інлайн new_exercise завжди стає видимою вкладкою чернетки."""
    sanitized = dict(raw_new)
    sanitized["tag_names"] = []
    ex_draft = await _build_exercise_draft(db, current_user, sanitized, leaf_by_slug, accessible_tags)
    # Якщо чернетка з такою ж назвою вже існує — перевикористовуємо її ref
    low_name = ex_draft.name.strip().lower()
    for existing_tid, existing_item in drafts.items():
        if (
            existing_item.kind == "exercise_create"
            and existing_item.exercise_draft is not None
            and existing_item.exercise_draft.name.strip().lower() == low_name
        ):
            return f"draft:{existing_tid}"

    new_tid = _clean_temp_id(None, "ex", drafts)
    drafts[new_tid] = AiWorkspaceDraftItem(
        temp_id=new_tid,
        kind="exercise_create",
        title=ex_draft.name,
        exercise_draft=ex_draft,
    )
    return f"draft:{new_tid}"


async def _hydrate_template_exercises(
    db: AsyncSession,
    current_user: User,
    raw_exercises: Any,
    drafts: Dict[str, AiWorkspaceDraftItem],
) -> List[AiTemplateExerciseDraft]:
    if not isinstance(raw_exercises, list):
        return []
    ex_ids = [
        eid
        for item in raw_exercises
        if isinstance(item, dict)
        for eid in [_safe_int(item.get("exercise_id"))]
        if eid is not None
    ]
    ex_by_id: Dict[int, Exercise] = {}
    notes_map: Dict[int, str] = {}
    saved_ids: set[int] = set()
    if ex_ids:
        res = await db.execute(
            exercise_detail_query().where(
                Exercise.id.in_(set(ex_ids)),
                Exercise.archived_at.is_(None),
                (Exercise.owner_id == current_user.id) | (Exercise.is_system == True),
            )
        )
        found = list(res.scalars().unique().all())
        ex_by_id = {e.id: e for e in found}
        found_ids = list(ex_by_id.keys())
        if found_ids:
            notes_map = await get_personal_notes_map(db, current_user.id, found_ids)
            saved_ids = await get_saved_source_ids(db, current_user.id)

    leaves: Optional[List[MuscleGroup]] = None
    leaf_by_slug: Optional[Dict[str, MuscleGroup]] = None

    out: List[AiTemplateExerciseDraft] = []
    for item in raw_exercises:
        if not isinstance(item, dict):
            continue
        eid = _safe_int(item.get("exercise_id"))
        eref = _norm_draft_ref(item.get("exercise_ref"))
        ref_tid = _ref_to_temp_id(eref)
        raw_new = item.get("new_exercise")
        note = str(item.get("note")).strip() if item.get("note") else None
        raw_sets = item.get("sets") if isinstance(item.get("sets"), list) else []
        norm_sets = [_normalize_set_draft(s) for s in raw_sets if isinstance(s, dict)]

        if eid is not None and eid in ex_by_id:
            ex_dict = build_exercise_dict(ex_by_id[eid], notes_map, saved_ids)
            out.append(
                AiTemplateExerciseDraft(
                    exercise_id=eid,
                    exercise=ExerciseResponse.model_validate(ex_dict),
                    note=note,
                    sets=norm_sets,
                )
            )
        elif eref and ref_tid in drafts and drafts[ref_tid].exercise_draft is not None:
            out.append(
                AiTemplateExerciseDraft(
                    exercise_ref=eref,
                    note=note,
                    sets=norm_sets,
                )
            )
        elif isinstance(raw_new, dict) and str(raw_new.get("name") or "").strip():
            if leaf_by_slug is None:
                leaves = await _get_leaf_muscles(db)
                leaf_by_slug = {g.slug: g for g in leaves}
            promoted_ref = await _auto_promote_inline_exercise(
                db, current_user, raw_new, drafts, leaf_by_slug, []
            )
            out.append(
                AiTemplateExerciseDraft(
                    exercise_ref=promoted_ref,
                    note=note,
                    sets=norm_sets,
                )
            )
    return out


async def _resolve_student_for_draft(
    db: AsyncSession, current_user: User, raw_student_id: Any
) -> Tuple[Optional[int], Optional[str], Optional[str]]:
    sid = _safe_int(raw_student_id)
    if sid is None or sid == current_user.id:
        return None, None, None
    if not current_user.is_trainer:
        return None, None, "Призначати тренування або програми іншим користувачам може лише тренер."
    rel = await _get_active_relationship(db, current_user.id, sid)
    if not rel:
        return None, None, "Не знайдено активного учня з таким ID."
    st_res = await db.execute(select(User).where(User.id == sid))
    st_user = st_res.scalar_one_or_none()
    if not st_user:
        return None, None, "Профіль учня не знайдено."
    return sid, (st_user.full_name or st_user.username or f"Учень #{sid}"), None


def _compute_dependencies_and_sort(
    drafts: Dict[str, AiWorkspaceDraftItem]
) -> List[AiWorkspaceDraftItem]:
    # Карта: temp_id дня програми -> temp_id програми
    prog_by_day_tid: Dict[str, str] = {}
    for item in drafts.values():
        if item.program_draft:
            for d in item.program_draft.days:
                if d.temp_id:
                    prog_by_day_tid[d.temp_id] = item.temp_id

    for item in drafts.values():
        deps: set[str] = set()
        if item.workout_day_draft:
            for ex in item.workout_day_draft.exercises:
                tid = _ref_to_temp_id(ex.exercise_ref)
                if tid and tid in drafts and tid != item.temp_id:
                    deps.add(tid)
        if item.program_draft:
            for d in item.program_draft.days:
                for ex in d.exercises:
                    tid = _ref_to_temp_id(ex.exercise_ref)
                    if tid and tid in drafts and tid != item.temp_id:
                        deps.add(tid)
        if item.session_draft:
            for ex in item.session_draft.exercises:
                tid = _ref_to_temp_id(ex.exercise_ref)
                if tid and tid in drafts and tid != item.temp_id:
                    deps.add(tid)
            src_tid = _ref_to_temp_id(item.session_draft.source_workout_day_ref)
            if src_tid:
                if src_tid in drafts and src_tid != item.temp_id:
                    deps.add(src_tid)
                elif src_tid in prog_by_day_tid and prog_by_day_tid[src_tid] != item.temp_id:
                    deps.add(prog_by_day_tid[src_tid])
        item.depends_on = sorted(deps)

    # Стабільне сортування за типом + урахування depends_on
    ordered = sorted(drafts.values(), key=lambda x: (_KIND_ORDER.get(x.kind, 99), x.temp_id))
    result: List[AiWorkspaceDraftItem] = []
    visited: set[str] = set()
    by_id = {x.temp_id: x for x in ordered}

    def _visit(node: AiWorkspaceDraftItem) -> None:
        if node.temp_id in visited:
            return
        visited.add(node.temp_id)
        for dep_id in node.depends_on:
            dep_node = by_id.get(dep_id)
            if dep_node is not None:
                _visit(dep_node)
        result.append(node)

    for item in ordered:
        _visit(item)
    return result


def _build_workspace_tool_declarations(is_trainer: bool) -> List[Dict[str, Any]]:
    set_schema: Dict[str, Any] = {
        "type": "object",
        "properties": {
            "planned_reps": {"type": "integer"},
            "planned_reps_max": {"type": "integer"},
            "planned_weight": {"type": "number"},
            "planned_duration_sec": {"type": "integer"},
            "planned_rpe": {
                "type": "number",
                "description": "Орієнтир важкості 1..10 (обов'язково вказуй 7–8.5 для робочих підходів, особливо якщо немає попередніх тренувань).",
            },
            "is_warmup": {"type": "boolean"},
        },
    }
    tpl_ex_schema: Dict[str, Any] = {
        "type": "object",
        "properties": {
            "exercise_id": {"type": "integer", "description": "ID існуючої вправи з каталогу"},
            "exercise_ref": {"type": "string", "description": "Посилання на чернетку вправи у форматі 'draft:<temp_id>'"},
            "note": {"type": "string"},
            "sets": {"type": "array", "items": set_schema},
        },
    }
    muscle_item_schema: Dict[str, Any] = {
        "type": "object",
        "properties": {
            "slug": {"type": "string", "description": "Лише реальний slug із 31 листка м'язів"},
            "role": {"type": "string", "enum": ["primary", "secondary", "stabilizer"]},
            "activation_weight": {"type": "number", "description": "0.05..1.00 (primary 0.85–1.0, secondary 0.4–0.65, stabilizer 0.2–0.35)"},
        },
        "required": ["slug", "role"],
    }
    new_exercise_schema: Dict[str, Any] = {
        "type": "object",
        "properties": {
            "name": {"type": "string", "description": "Назва вправи українською"},
            "tracking_type": {"type": "string", "enum": ["reps", "duration"]},
            "description": {
                "type": "string",
                "description": "Короткий опис (3–7 слів українською). Для конкретної варіації — спочатку вказати особливість (кут лавки, ручка, хват, акцент).",
            },
            "details": {
                "type": "string",
                "description": "Стисла техніка виконання українською (вихідна позиція, рух, дихання, помилки).",
            },
            "muscles": {
                "type": "array",
                "description": "Усі анатомічно доречні листкові м'язи (зазвичай 2–5: primary + secondary + stabilizer).",
                "items": muscle_item_schema,
            },
            "personal_note": {"type": "string"},
        },
        "required": ["name", "tracking_type", "description", "details", "muscles"],
    }

    tools: List[Dict[str, Any]] = [
        # Read-only
        {
            "type": "function",
            "name": "list_muscle_groups",
            "description": "Повертає 31 листкову групу м'язів (slug, name, body_region, view_side).",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "type": "function",
            "name": "list_tags",
            "description": "Повертає доступні теги вправ.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "type": "function",
            "name": "search_exercises",
            "description": "Шукає існуючі вправи користувача та системні вправи.",
            "parameters": {
                "type": "object",
                "properties": {"query": {"type": "string"}},
            },
        },
        {
            "type": "function",
            "name": "get_exercise_details",
            "description": "Повертає повні деталі вправи за exercise_id.",
            "parameters": {
                "type": "object",
                "properties": {"exercise_id": {"type": "integer"}},
                "required": ["exercise_id"],
            },
        },
        {
            "type": "function",
            "name": "list_my_programs_and_templates",
            "description": "Повертає програми користувача з днями та окремі шаблони Галереї.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "type": "function",
            "name": "get_program_details",
            "description": "Повертає повний вміст програми (дні, вправи, підходи).",
            "parameters": {
                "type": "object",
                "properties": {"program_id": {"type": "integer"}},
                "required": ["program_id"],
            },
        },
        {
            "type": "function",
            "name": "get_workout_day_details",
            "description": "Повертає деталі дня програми або шаблону тренування.",
            "parameters": {
                "type": "object",
                "properties": {"workout_day_id": {"type": "integer"}},
                "required": ["workout_day_id"],
            },
        },
        {
            "type": "function",
            "name": "get_recent_sessions",
            "description": "Повертає останні 1..5 тренувань (власних або учня).",
            "parameters": {
                "type": "object",
                "properties": {
                    "student_id": {"type": "integer"},
                    "limit": {"type": "integer"},
                },
            },
        },
        {
            "type": "function",
            "name": "get_planning_context",
            "description": (
                "Єдиний інструмент контексту перед плануванням тренування/програми. "
                "Повертає останні 5 тренувань цільового користувача (для учня — незалежно від can_view_history_after), "
                "персональні програми учня (та загальні програми/шаблони тренера) або власні програми й шаблони користувача."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "target_student_id": {
                        "type": "integer",
                        "description": "ID активного учня (НЕ передавати, якщо плануєш тренування самому собі).",
                    },
                },
            },
        },
        {
            "type": "function",
            "name": "get_muscle_load_stats",
            "description": "Повертає статистику навантаження на м'язи (за останні N днів) для аналізу та відповідей на запитання.",
            "parameters": {
                "type": "object",
                "properties": {
                    "days": {"type": "integer"},
                    "student_id": {"type": "integer"},
                    "mode": {"type": "string", "enum": ["weighted", "primary_only"]},
                },
            },
        },
        {
            "type": "function",
            "name": "get_exercise_history_stats",
            "description": "Повертає KPI (макс. вага, 1RM, тоннаж) та історію виконань вправи.",
            "parameters": {
                "type": "object",
                "properties": {
                    "exercise_id": {"type": "integer"},
                    "student_id": {"type": "integer"},
                },
                "required": ["exercise_id"],
            },
        },
    ]

    if is_trainer:
        tools.extend(
            [
                {
                    "type": "function",
                    "name": "list_my_students",
                    "description": "Повертає список активних учнів тренера.",
                    "parameters": {"type": "object", "properties": {}},
                },
                {
                    "type": "function",
                    "name": "get_student_planning_context",
                    "description": "Повертає trainer_note, програми учня, наступний день і останні 5 сесій з фідбеком.",
                    "parameters": {
                        "type": "object",
                        "properties": {"student_id": {"type": "integer"}},
                        "required": ["student_id"],
                    },
                },
            ]
        )

    # Non-terminal virtual Draft Workspace tools
    tools.extend(
        [
            {
                "type": "function",
                "name": "draft_create_exercise",
                "description": "Додає в Draft Workspace чернетку створення нової вправи. Повертає ref 'draft:<temp_id>', на який можна посилатись у шаблонах, програмах і сесіях.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "temp_id": {"type": "string", "description": "Унікальний ідентифікатор, напр. 'ex_1'"},
                        **new_exercise_schema["properties"],
                    },
                    "required": ["temp_id", *new_exercise_schema["required"]],
                },
            },
            {
                "type": "function",
                "name": "draft_update_exercise",
                "description": "Додає в Draft Workspace чернетку редагування існуючої власної вправи.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "temp_id": {"type": "string"},
                        "exercise_id": {"type": "integer"},
                        "name": {"type": "string"},
                        "tracking_type": {"type": "string", "enum": ["reps", "duration"]},
                        "description": {"type": "string"},
                        "details": {"type": "string"},
                        "muscles": {"type": "array", "items": muscle_item_schema},
                        "tag_names": {"type": "array", "items": {"type": "string"}},
                        "personal_note": {"type": "string"},
                    },
                    "required": ["temp_id", "exercise_id"],
                },
            },
            {
                "type": "function",
                "name": "draft_create_workout_day",
                "description": "Додає в Draft Workspace чернетку нового шаблону тренування (Галерея). Повертає ref 'draft:<temp_id>'.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "temp_id": {"type": "string"},
                        "title": {"type": "string"},
                        "description": {"type": "string"},
                        "exercises": {"type": "array", "items": tpl_ex_schema},
                    },
                    "required": ["temp_id", "title", "exercises"],
                },
            },
            {
                "type": "function",
                "name": "draft_update_workout_day",
                "description": "Додає в Draft Workspace чернетку оновлення існуючого шаблону/дня тренування.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "temp_id": {"type": "string"},
                        "workout_day_id": {"type": "integer"},
                        "title": {"type": "string"},
                        "description": {"type": "string"},
                        "exercises": {"type": "array", "items": tpl_ex_schema},
                    },
                    "required": ["temp_id", "workout_day_id", "exercises"],
                },
            },
            {
                "type": "function",
                "name": "draft_create_program",
                "description": "Додає в Draft Workspace чернетку нової багатоденної програми (опціонально прив'язаної до учня). Кожен день може мати temp_id для посилання з draft_plan_session.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "temp_id": {"type": "string"},
                        "title": {"type": "string"},
                        "description": {"type": "string"},
                        "assign_to_student_id": {"type": "integer"},
                        "days": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "temp_id": {"type": "string", "description": "Напр. 'day_1'"},
                                    "title": {"type": "string"},
                                    "description": {"type": "string"},
                                    "exercises": {"type": "array", "items": tpl_ex_schema},
                                },
                                "required": ["title", "exercises"],
                            },
                        },
                    },
                    "required": ["temp_id", "title", "days"],
                },
            },
            {
                "type": "function",
                "name": "draft_update_program",
                "description": "Додає в Draft Workspace чернетку оновлення існуючої програми (усі її дні).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "temp_id": {"type": "string"},
                        "program_id": {"type": "integer"},
                        "title": {"type": "string"},
                        "description": {"type": "string"},
                        "assign_to_student_id": {"type": "integer"},
                        "days": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "day_id": {"type": "integer"},
                                    "temp_id": {"type": "string"},
                                    "title": {"type": "string"},
                                    "description": {"type": "string"},
                                    "exercises": {"type": "array", "items": tpl_ex_schema},
                                },
                                "required": ["title", "exercises"],
                            },
                        },
                    },
                    "required": ["temp_id", "program_id", "days"],
                },
            },
            {
                "type": "function",
                "name": "draft_plan_session",
                "description": (
                    "Додає або оновлює в Draft Workspace чернетку запланованого тренування (собі або учню). "
                    "Для нових вправ СПЕРШУ створи їх через draft_create_exercise і передай exercise_ref='draft:<temp_id>'. "
                    "При оновленні існуючого temp_id НЕ скидай assign_to_student_id (не передавай поле, щоб зберегти поточного отримувача)."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "temp_id": {"type": "string"},
                        "title": {"type": "string"},
                        "description": {"type": "string"},
                        "planned_date": {"type": "string", "description": "YYYY-MM-DD"},
                        "rest_duration_seconds": {"type": "integer"},
                        "assign_to_student_id": {
                            "type": "integer",
                            "description": "ID активного учня (передавай null/не передавай, лише якщо точно для себе).",
                        },
                        "source_workout_day_id": {"type": "integer"},
                        "source_workout_day_ref": {"type": "string", "description": "Напр. 'draft:day_1'"},
                        "exercises": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "exercise_id": {"type": "integer", "description": "ID існуючої вправи"},
                                    "exercise_ref": {"type": "string", "description": "Посилання 'draft:<temp_id>' на вправу з draft_create_exercise"},
                                    "note": {"type": "string"},
                                    "sets": {"type": "array", "items": set_schema},
                                },
                            },
                        },
                    },
                    "required": ["temp_id", "title", "planned_date", "exercises"],
                },
            },
            {
                "type": "function",
                "name": "remove_draft",
                "description": "Видаляє чернетку з Draft Workspace за temp_id.",
                "parameters": {
                    "type": "object",
                    "properties": {"temp_id": {"type": "string"}},
                    "required": ["temp_id"],
                },
            },
        ]
    )
    return tools


async def _build_workspace_prefetch_context(
    db: AsyncSession, current_user: User
) -> Dict[str, Any]:
    """Збирає компактний стартовий контекст для run_ai_workspace до 1-го кроку LLM."""
    # Активні учні (тільки для тренера)
    students: List[Dict[str, Any]] = []
    if current_user.is_trainer:
        st_res = await db.execute(
            select(TrainerRelationship, User)
            .join(User, User.id == TrainerRelationship.student_id)
            .where(
                TrainerRelationship.trainer_id == current_user.id,
                TrainerRelationship.status == "ACTIVE",
            )
            .order_by(User.full_name.asc(), User.id.asc())
        )
        for rel, u in st_res.all():
            students.append(
                {
                    "student_id": u.id,
                    "full_name": u.full_name or u.username or f"Учень #{u.id}",
                    "username": u.username,
                    "trainer_note": (rel.trainer_note or "")[:120] or None,
                }
            )

    # Усі доступні вправи (особисті + системні, до 250)
    ex_res = await db.execute(
        select(Exercise.id, Exercise.name, Exercise.tracking_type, Exercise.description)
        .where(
            Exercise.archived_at.is_(None),
            (Exercise.owner_id == current_user.id) | (Exercise.is_system == True),
        )
        .order_by(Exercise.is_system.asc(), Exercise.name.asc())
        .limit(250)
    )
    exercises = [
        {
            "id": eid,
            "name": name,
            "tracking_type": tt,
            "description": (desc_txt or "").strip()[:60] or None,
        }
        for eid, name, tt, desc_txt in ex_res.all()
    ]

    # 31 листкова група м'язів
    leaves = await _get_leaf_muscles(db)
    muscles_by_region: Dict[str, List[str]] = {}
    for g in leaves:
        muscles_by_region.setdefault(g.body_region, []).append(f"{g.slug}({g.name})")

    return {
        "students": students,
        "exercises": exercises,
        "muscles_by_region": muscles_by_region,
    }


def _summarize_current_drafts_for_prompt(current_drafts: Dict[str, AiWorkspaceDraftItem]) -> str:
    if not current_drafts:
        return ""
    compact: List[Dict[str, Any]] = []
    for d in current_drafts.values():
        entry: Dict[str, Any] = {
            "temp_id": d.temp_id,
            "kind": d.kind,
            "title": d.title,
        }
        if d.exercise_draft:
            ed = d.exercise_draft
            entry["exercise"] = {
                "name": ed.name,
                "tracking_type": ed.tracking_type,
                "description": ed.description,
                "muscles": [
                    f"{m.muscle_group.slug if m.muscle_group else m.muscle_group_id}:{m.role}:{float(m.activation_weight)}"
                    for m in ed.muscles
                ],
            }
        if d.workout_day_draft:
            wd = d.workout_day_draft
            entry["workout_day"] = {
                "day_id": wd.day_id,
                "title": wd.title,
                "description": wd.description,
                "exercises": [
                    {
                        "exercise_id": ex.exercise_id,
                        "exercise_ref": ex.exercise_ref,
                        "name": ex.exercise.name if ex.exercise else None,
                        "sets": [
                            {
                                "reps": st.planned_reps,
                                "reps_max": st.planned_reps_max,
                                "weight": float(st.planned_weight) if st.planned_weight is not None else None,
                                "dur": st.planned_duration_sec,
                                "rpe": float(st.planned_rpe) if st.planned_rpe is not None else None,
                                "warmup": st.is_warmup,
                            }
                            for st in ex.sets
                        ],
                    }
                    for ex in wd.exercises
                ],
            }
        if d.program_draft:
            pg = d.program_draft
            entry["program"] = {
                "program_id": d.program_id,
                "title": pg.title,
                "description": pg.description,
                "assign_to_student_id": pg.assign_to_student_id,
                "assign_to_student_name": pg.assign_to_student_name,
                "days": [
                    {"temp_id": dy.temp_id, "day_id": dy.day_id, "title": dy.title, "exercises_count": len(dy.exercises)}
                    for dy in pg.days
                ],
            }
        if d.session_draft:
            sd = d.session_draft
            entry["session"] = {
                "title": sd.title,
                "description": sd.description,
                "planned_date": sd.planned_date.isoformat(),
                "rest_duration_seconds": sd.rest_duration_seconds,
                "assign_to_student_id": sd.assign_to_student_id,
                "assign_to_student_name": sd.assign_to_student_name,
                "source_workout_day_id": sd.source_workout_day_id,
                "source_workout_day_ref": sd.source_workout_day_ref,
                "exercises": [
                    {
                        "exercise_id": ex.exercise_id,
                        "exercise_ref": ex.exercise_ref,
                        "name": ex.exercise.name if ex.exercise else (ex.new_exercise.name if ex.new_exercise else None),
                        "sets": [
                            {
                                "reps": st.planned_reps,
                                "reps_max": st.planned_reps_max,
                                "weight": float(st.planned_weight) if st.planned_weight is not None else None,
                                "dur": st.planned_duration_sec,
                                "rpe": float(st.planned_rpe) if st.planned_rpe is not None else None,
                                "warmup": st.is_warmup,
                            }
                            for st in ex.sets
                        ],
                    }
                    for ex in sd.exercises
                ],
            }
        compact.append(entry)
    return (
        "\nПОТОЧНІ ВІДКРИТІ ЧЕРНЕТКИ У WORKSPACE (при уточненні ЗАВЖДИ зберігай assign_to_student_id, "
        "planned_date та інші незмінені поля; оновлюй за тим самим temp_id або видаляй через remove_draft):\n"
        + json.dumps(compact, ensure_ascii=False)
        + "\n"
    )


def _build_workspace_system_instruction(
    current_user: User,
    today_date: date,
    current_drafts: Dict[str, AiWorkspaceDraftItem],
    prefetch_ctx: Optional[Dict[str, Any]] = None,
) -> str:
    weekday = UK_WEEKDAYS[today_date.weekday()]
    role_text = (
        "Тренер (може планувати тренування та прив'язувати програми собі й активним учням)"
        if current_user.is_trainer
        else "Атлет (працює тільки зі своїми даними)"
    )
    user_name = current_user.full_name or current_user.username or "Користувач"
    username_str = f" (@{current_user.username})" if current_user.username else ""

    ctx = prefetch_ctx or {}
    students = ctx.get("students") or []
    exercises = ctx.get("exercises") or []
    muscles_by_region = ctx.get("muscles_by_region") or {}

    students_block = ""
    if current_user.is_trainer:
        if students:
            s_lines = [
                f"- student_id={s['student_id']} | name=\"{s['full_name']}\""
                + (f" | @{s['username']}" if s.get("username") else "")
                + (f" | trainer_note=\"{s['trainer_note']}\"" if s.get("trainer_note") else "")
                for s in students
            ]
            students_block = "\nАКТИВНІ УЧНІ (для учня ОБОВ'ЯЗКОВО передавай точний assign_to_student_id):\n" + "\n".join(s_lines) + "\n"
        else:
            students_block = "\nАКТИВНІ УЧНІ: немає.\n"

    ex_block = ""
    if exercises:
        ex_lines = [
            f"- id={e['id']} | {e['name']} | {e['tracking_type']}"
            + (f" — {e['description']}" if e.get("description") else "")
            for e in exercises
        ]
        ex_block = f"\nДОСТУПНІ ВПРАВИ (користувача та системні, {len(exercises)} шт.):\n" + "\n".join(ex_lines) + "\n"
    else:
        ex_block = "\nДОСТУПНІ ВПРАВИ: каталог порожній — створюй потрібні через draft_create_exercise.\n"

    muscles_block = ""
    if muscles_by_region:
        m_lines = [f"- {reg}: {', '.join(items)}" for reg, items in muscles_by_region.items()]
        muscles_block = "\n31 ЛИСТКОВА ГРУПА М'ЯЗІВ (використовуй ТІЛЬКИ ці slug):\n" + "\n".join(m_lines) + "\n"

    drafts_block = _summarize_current_drafts_for_prompt(current_drafts)

    return (
        f"Ти — ШІ-помічник GymBot у режимі Draft Workspace. Сьогодні {today_date.isoformat()} ({weekday}).\n"
        f"ХТО ЗВЕРТАЄТЬСЯ: user_id={current_user.id}, ім'я=\"{user_name}\"{username_str}. Роль: {role_text}.\n"
        "ВАЖЛИВО ПРО ПРИЗНАЧЕННЯ: якщо запит стосується самого користувача — НЕ передавай `assign_to_student_id` (або null). "
        "Якщо запит стосується конкретного учня зі списку нижче — передавай точний `assign_to_student_id`. "
        "При редагуванні існуючої чернетки НІКОЛИ не змінюй її отримувача, якщо користувач явно про це не попросив.\n"
        f"{students_block}"
        f"{ex_block}"
        f"{muscles_block}"
        f"{drafts_block}"
        "РОБОЧА СХЕМА (3 кроки):\n"
        "1. Проаналізуй запит разом із наведеними вище учнями, вправами, м'язами та відкритими чернетками.\n"
        "2. Якщо задача пов'язана з плануванням/коригуванням тренування чи програми — у ПЕРШІЙ відповіді виклич "
        "`get_planning_context(target_student_id=...)` (без target_student_id для себе, або з student_id учня). "
        "Якщо береш конкретний день програми/шаблону — дочитай його через `get_workout_day_details(workout_day_id)`.\n"
        "3. Створи відсутні вправи через `draft_create_exercise(temp_id=...)`, а потім збери програму/шаблон/тренування, "
        "посилаючись на нові вправи через `exercise_ref: 'draft:<temp_id>'` (НІКОЛИ не ховай нові вправи всередину сесії!).\n"
        "ПРАВИЛА ДЛЯ ВПРАВ (`draft_create_exercise`):\n"
        "- Завжди підбирай УСІ анатомічно доречні листкові м'язи (зазвичай 2–5: primary 0.85–1.00, secondary 0.40–0.65, stabilizer 0.20–0.35; не обмежуйся 1 м'язом для базових/багатосуглобових вправ).\n"
        "- `description` (3–7 слів українською): для стандартної вправи — короткий опис; для конкретної варіації — "
        "Спершу вкажи особливість (напр. 'Лавка 30°, акцент на верх грудей' або 'Вузька V-ручка, акцент на найширші').\n"
        "- `details`: коротка структурована техніка виконання українською (вихідне положення, рух, дихання, помилки).\n"
        "- ТЕГИ НЕ ДОДАВАЙ (залишай порожньо).\n"
        "ПРАВИЛА ДЛЯ ПЛАНУВАННЯ ТРЕНУВАНЬ:\n"
        "- Підбирай повтори і ваги на основі програми або попередніх тренувань цільового користувача.\n"
        "- ЗАВЖДИ вказуй `planned_rpe` у робочих підходах (напр. 7–8.5), особливо якщо немає попередніх тренувань або невідомі робочі ваги.\n"
        "- Для запитань/аналітики використовуй `get_muscle_load_stats` / `get_exercise_history_stats` / `get_recent_sessions` і відповідай текстом без створення чернеток.\n"
        "- Якщо в запиті згадано учня, якого немає або збігів >1 — коротко перепитай текстом українською.\n"
        "- Якщо дату не вказано — використовуй сьогоднішню дату (або дату наявної чернетки при редагуванні).\n"
        "- Наприкінці завжди дай коротку відповідь українською (1–4 речення)."
    )


async def _dispatch_workspace_tool(
    db: AsyncSession,
    current_user: User,
    name: str,
    args: Dict[str, Any],
    drafts: Dict[str, AiWorkspaceDraftItem],
    today_date: date,
) -> Any:
    # Read-only tools
    if name == "get_planning_context":
        return await _tool_get_planning_context(
            db, current_user, _safe_int(args.get("target_student_id"))
        )
    if name == "get_exercise_details":
        return await _tool_get_exercise_details(db, current_user, _safe_int(args.get("exercise_id")))
    if name == "get_program_details":
        return await _tool_get_program_details(db, current_user, _safe_int(args.get("program_id")))
    if name == "get_muscle_load_stats":
        return await _tool_get_muscle_load_stats(
            db,
            current_user,
            days=_safe_int(args.get("days")) or 7,
            student_id=_safe_int(args.get("student_id")),
            mode=str(args.get("mode") or "weighted"),
        )
    if name == "get_exercise_history_stats":
        return await _tool_get_exercise_history_stats(
            db,
            current_user,
            exercise_id=_safe_int(args.get("exercise_id")),
            student_id=_safe_int(args.get("student_id")),
        )
    if name in {
        "list_muscle_groups",
        "list_tags",
        "search_exercises",
        "list_my_programs_and_templates",
        "get_workout_day_details",
        "get_recent_sessions",
        "list_my_students",
        "get_student_planning_context",
    }:
        return await _dispatch_read_tool(db, current_user, name, args)

    # Virtual draft tools
    if name == "remove_draft":
        tid = _ref_to_temp_id(str(args.get("temp_id") or ""))
        if tid and tid in drafts:
            del drafts[tid]
            return {"status": "removed", "temp_id": tid}
        return {"error": f"Чернетку '{tid}' не знайдено"}

    if name == "draft_create_exercise":
        tid = _clean_temp_id(args.get("temp_id"), "ex", drafts)
        clean_args = dict(args)
        clean_args["tag_names"] = []  # За вимогою не додавати теги до новостворених вправ
        ex_draft = await _build_exercise_draft(db, current_user, clean_args)
        drafts[tid] = AiWorkspaceDraftItem(
            temp_id=tid,
            kind="exercise_create",
            title=ex_draft.name,
            exercise_draft=ex_draft,
        )
        return {"status": "drafted", "temp_id": tid, "ref": f"draft:{tid}", "name": ex_draft.name}

    if name == "draft_update_exercise":
        ex_id = _safe_int(args.get("exercise_id"))
        if not ex_id:
            return {"error": "Не вказано exercise_id"}
        res = await db.execute(exercise_detail_query().where(Exercise.id == ex_id))
        ex = res.scalars().unique().one_or_none()
        if not ex or ex.archived_at is not None:
            return {"error": "Вправу не знайдено"}
        can_edit = (not ex.is_system and ex.owner_id == current_user.id) or (
            ex.is_system and current_user.tg_id in settings.admin_tg_ids
        )
        if not can_edit:
            return {"error": "Немає прав для редагування цієї вправи (можна створити власну копію через draft_create_exercise)"}

        notes_map = await get_personal_notes_map(db, current_user.id, [ex.id])
        merged: Dict[str, Any] = {
            "name": args.get("name") if args.get("name") is not None else ex.name,
            "tracking_type": args.get("tracking_type") if args.get("tracking_type") is not None else ex.tracking_type,
            "description": args.get("description") if "description" in args else ex.description,
            "details": args.get("details") if "details" in args else ex.details,
            "personal_note": args.get("personal_note") if "personal_note" in args else notes_map.get(ex.id),
            "tag_names": (
                args.get("tag_names")
                if "tag_names" in args and isinstance(args.get("tag_names"), list)
                else [et.tag.name for et in ex.exercise_tags if et.tag is not None]
            ),
            "muscles": (
                args.get("muscles")
                if "muscles" in args and isinstance(args.get("muscles"), list)
                else [
                    {
                        "slug": em.muscle_group.slug,
                        "role": em.role,
                        "activation_weight": float(em.activation_weight),
                    }
                    for em in ex.muscles
                    if em.muscle_group is not None
                ]
            ),
        }
        ex_draft = await _build_exercise_draft(db, current_user, merged)
        tid = _clean_temp_id(args.get("temp_id"), "ex_upd", drafts)
        drafts[tid] = AiWorkspaceDraftItem(
            temp_id=tid,
            kind="exercise_update",
            title=ex_draft.name,
            exercise_id=ex.id,
            exercise_draft=ex_draft,
        )
        return {"status": "drafted", "temp_id": tid, "ref": f"draft:{tid}", "exercise_id": ex.id}

    if name in {"draft_create_workout_day", "draft_update_workout_day"}:
        is_update = name == "draft_update_workout_day"
        wd_id = _safe_int(args.get("workout_day_id")) if is_update else None
        existing_title = "Шаблон тренування"
        existing_desc = None
        if is_update:
            if not wd_id:
                return {"error": "Не вказано workout_day_id"}
            wres = await db.execute(
                select(WorkoutDay).where(WorkoutDay.id == wd_id, WorkoutDay.owner_id == current_user.id)
            )
            wday = wres.scalar_one_or_none()
            if not wday:
                return {"error": "Шаблон не знайдено або немає доступу"}
            existing_title = wday.title
            existing_desc = wday.description

        tid = _clean_temp_id(args.get("temp_id"), "tpl", drafts)
        title = str(args.get("title") or existing_title).strip()[:150] or existing_title
        desc_val = str(args.get("description")).strip() if args.get("description") else existing_desc
        exercises = await _hydrate_template_exercises(db, current_user, args.get("exercises"), drafts)
        drafts[tid] = AiWorkspaceDraftItem(
            temp_id=tid,
            kind="workout_day_update" if is_update else "workout_day_create",
            title=title,
            workout_day_id=wd_id,
            workout_day_draft=AiWorkoutDayDraft(
                temp_id=tid,
                day_id=wd_id,
                title=title,
                description=desc_val,
                exercises=exercises,
            ),
        )
        return {"status": "drafted", "temp_id": tid, "ref": f"draft:{tid}", "exercises_count": len(exercises)}

    if name in {"draft_create_program", "draft_update_program"}:
        is_update = name == "draft_update_program"
        prog_id = _safe_int(args.get("program_id")) if is_update else None
        existing_title = "Нова програма"
        existing_desc = None
        existing_student_id: Optional[int] = None
        if is_update:
            if not prog_id:
                return {"error": "Не вказано program_id"}
            pres = await db.execute(
                select(WorkoutProgram).where(
                    WorkoutProgram.id == prog_id, WorkoutProgram.owner_id == current_user.id
                )
            )
            prog = pres.scalar_one_or_none()
            if not prog:
                return {"error": "Програму не знайдено або немає доступу"}
            existing_title = prog.title
            existing_desc = prog.description
            existing_student_id = prog.assigned_student_id

        tid = _clean_temp_id(args.get("temp_id"), "prog", drafts)
        prev_item = drafts.get(tid)
        if is_update:
            raw_sid = args.get("assign_to_student_id") if "assign_to_student_id" in args else existing_student_id
        elif "assign_to_student_id" in args:
            raw_sid = args.get("assign_to_student_id")
        elif prev_item is not None and prev_item.program_draft is not None:
            raw_sid = prev_item.program_draft.assign_to_student_id
        else:
            raw_sid = None
        st_id, st_name, st_err = await _resolve_student_for_draft(db, current_user, raw_sid)
        if st_err:
            return {"error": st_err}

        title = str(args.get("title") or (prev_item.title if prev_item else existing_title)).strip()[:150] or existing_title
        desc_val = (
            str(args.get("description")).strip()
            if "description" in args and args.get("description")
            else (prev_item.program_draft.description if prev_item and prev_item.program_draft and "description" not in args else existing_desc)
        )
        raw_days = args.get("days") if isinstance(args.get("days"), list) else []
        days_out: List[AiWorkoutDayDraft] = []
        day_refs: List[str] = []
        for idx, d_raw in enumerate(raw_days):
            if not isinstance(d_raw, dict):
                continue
            d_tid = _clean_temp_id(d_raw.get("temp_id"), f"{tid}_d{idx + 1}", drafts)
            d_id = _safe_int(d_raw.get("day_id")) if is_update else None
            d_title = str(d_raw.get("title") or f"День {idx + 1}").strip()[:150]
            d_desc = str(d_raw.get("description")).strip() if d_raw.get("description") else None
            d_exercises = await _hydrate_template_exercises(
                db, current_user, d_raw.get("exercises"), drafts
            )
            days_out.append(
                AiWorkoutDayDraft(
                    temp_id=d_tid,
                    day_id=d_id,
                    title=d_title,
                    description=d_desc,
                    exercises=d_exercises,
                )
            )
            day_refs.append(f"draft:{d_tid}")

        drafts[tid] = AiWorkspaceDraftItem(
            temp_id=tid,
            kind="program_update" if is_update else "program_create",
            title=title,
            program_id=prog_id,
            program_draft=AiProgramDraft(
                title=title,
                description=desc_val,
                assign_to_student_id=st_id,
                assign_to_student_name=st_name,
                days=days_out,
            ),
        )
        return {"status": "drafted", "temp_id": tid, "ref": f"draft:{tid}", "day_refs": day_refs}

    if name == "draft_plan_session":
        tid = _clean_temp_id(args.get("temp_id"), "sess", drafts)
        prev_item = drafts.get(tid)
        prev_sd = prev_item.session_draft if prev_item is not None else None

        # Зберігаємо попереднього отримувача, якщо ключ явно не передано при редагуванні чернетки
        if "assign_to_student_id" in args:
            raw_sid = args.get("assign_to_student_id")
        elif prev_sd is not None:
            raw_sid = prev_sd.assign_to_student_id
        else:
            raw_sid = None

        st_id, st_name, st_err = await _resolve_student_for_draft(db, current_user, raw_sid)
        if st_err:
            return {"error": st_err}
        target_owner_id = st_id if st_id is not None else current_user.id

        source_day_id = (
            _safe_int(args.get("source_workout_day_id"))
            if "source_workout_day_id" in args
            else (prev_sd.source_workout_day_id if prev_sd else None)
        )
        if source_day_id is not None:
            wd_res = await db.execute(
                select(WorkoutDay.id).where(
                    WorkoutDay.id == source_day_id,
                    WorkoutDay.owner_id == current_user.id,
                )
            )
            if wd_res.scalar_one_or_none() is None:
                source_day_id = None

        source_day_ref = (
            _norm_draft_ref(args.get("source_workout_day_ref"))
            if "source_workout_day_ref" in args
            else (prev_sd.source_workout_day_ref if prev_sd else None)
        )

        planned_date = prev_sd.planned_date if prev_sd is not None else today_date
        raw_date = str(args.get("planned_date") or "").strip()
        if raw_date:
            try:
                planned_date = date.fromisoformat(raw_date[:10])
            except ValueError:
                pass

        rest_sec = (
            _safe_int(args.get("rest_duration_seconds"), 10, 600)
            if "rest_duration_seconds" in args
            else (prev_sd.rest_duration_seconds if prev_sd else 90)
        ) or 90
        title = str(args.get("title") or (prev_sd.title if prev_sd else "")).strip()[:150] or "Нове тренування"
        description = (
            (str(args.get("description")).strip() if args.get("description") else None)
            if "description" in args
            else (prev_sd.description if prev_sd else None)
        )

        raw_exercises = args.get("exercises") if isinstance(args.get("exercises"), list) else []
        candidate_ids = [
            eid
            for item in raw_exercises
            if isinstance(item, dict)
            for eid in [_safe_int(item.get("exercise_id"))]
            if eid is not None
        ]
        ex_by_id: Dict[int, Exercise] = {}
        notes_map: Dict[int, str] = {}
        saved_ids: set[int] = set()
        last_sets_map: Dict[int, List[dict]] = {}
        if candidate_ids:
            ex_res = await db.execute(
                exercise_detail_query().where(
                    Exercise.id.in_(set(candidate_ids)),
                    Exercise.archived_at.is_(None),
                    (Exercise.owner_id == current_user.id) | (Exercise.is_system == True),
                )
            )
            found = list(ex_res.scalars().unique().all())
            ex_by_id = {e.id: e for e in found}
            found_ids = list(ex_by_id.keys())
            if found_ids:
                notes_map = await get_personal_notes_map(db, current_user.id, found_ids)
                saved_ids = await get_saved_source_ids(db, current_user.id)
                last_sets_map = await get_last_sets_map(
                    db, target_owner_id, found_ids, exclude_session_id=-1
                )

        leaves = await _get_leaf_muscles(db)
        leaf_by_slug = {g.slug: g for g in leaves}
        accessible_tags = await _get_accessible_tags(db, current_user)

        draft_exercises: List[AiSessionExerciseDraft] = []
        for item in raw_exercises:
            if not isinstance(item, dict):
                continue
            eid = _safe_int(item.get("exercise_id"))
            eref = _norm_draft_ref(item.get("exercise_ref"))
            ref_tid = _ref_to_temp_id(eref)
            raw_new = item.get("new_exercise")
            raw_sets = item.get("sets") if isinstance(item.get("sets"), list) else []
            norm_sets = [_normalize_set_draft(s) for s in raw_sets if isinstance(s, dict)]
            note = str(item.get("note")).strip() if item.get("note") else None

            if eid is not None and eid in ex_by_id:
                ex_dict = build_exercise_dict(ex_by_id[eid], notes_map, saved_ids)
                draft_exercises.append(
                    AiSessionExerciseDraft(
                        exercise_id=eid,
                        exercise=ExerciseResponse.model_validate(ex_dict),
                        note=note,
                        sets=norm_sets,
                        last_sets=last_sets_map.get(eid, []),
                    )
                )
            elif eref and ref_tid in drafts and drafts[ref_tid].exercise_draft is not None:
                draft_exercises.append(
                    AiSessionExerciseDraft(
                        exercise_ref=eref,
                        note=note,
                        sets=norm_sets,
                        last_sets=[],
                    )
                )
            elif isinstance(raw_new, dict) and str(raw_new.get("name") or "").strip():
                # Auto-promote: завжди виносимо нову вправу у видиму окрему вкладку чернетки
                promoted_ref = await _auto_promote_inline_exercise(
                    db, current_user, raw_new, drafts, leaf_by_slug, []
                )
                draft_exercises.append(
                    AiSessionExerciseDraft(
                        exercise_ref=promoted_ref,
                        note=note,
                        sets=norm_sets,
                        last_sets=[],
                    )
                )

        drafts[tid] = AiWorkspaceDraftItem(
            temp_id=tid,
            kind="session_plan",
            title=title,
            session_draft=AiSessionDraft(
                title=title,
                description=description,
                planned_date=planned_date,
                rest_duration_seconds=rest_sec,
                assign_to_student_id=st_id,
                assign_to_student_name=st_name,
                source_workout_day_id=source_day_id,
                source_workout_day_ref=source_day_ref,
                exercises=draft_exercises,
            ),
        )
        return {"status": "drafted", "temp_id": tid, "ref": f"draft:{tid}", "exercises_count": len(draft_exercises)}

    return {"error": f"Невідомий інструмент: {name}"}


async def run_ai_workspace(
    db: AsyncSession,
    current_user: User,
    text: str,
    *,
    model: Optional[str] = None,
    today: Optional[date] = None,
    current_drafts: Optional[List[AiWorkspaceDraftItem]] = None,
    client_override: Any = None,
) -> AiWorkspaceResponse:
    prompt_text = (text or "").strip()
    chosen_model = model if model in ALLOWED_AI_MODELS else settings.GEMINI_MODEL
    if not prompt_text:
        return AiWorkspaceResponse(
            answer_text="Введи або надиктуй запит.",
            model_used=chosen_model,
            items=list(current_drafts or []),
        )

    today_date = today or date.today()
    client = client_override if client_override is not None else _create_genai_client()
    drafts: Dict[str, AiWorkspaceDraftItem] = {
        d.temp_id: d.model_copy(deep=True) for d in (current_drafts or [])
    }

    prefetch_ctx = await _build_workspace_prefetch_context(db, current_user)
    tools = _build_workspace_tool_declarations(current_user.is_trainer)
    system_instruction = _build_workspace_system_instruction(
        current_user, today_date, drafts, prefetch_ctx
    )

    current_input: Any = prompt_text
    previous_id: Optional[str] = None
    last_interaction: Any = None

    for _ in range(MAX_WORKSPACE_TURNS):
        def _call(inp=current_input, prev_id=previous_id):
            kwargs: Dict[str, Any] = {
                "model": chosen_model,
                "input": inp,
                "tools": tools,
                "system_instruction": system_instruction,
            }
            if prev_id is not None:
                kwargs["previous_interaction_id"] = prev_id
            return client.interactions.create(**kwargs)

        try:
            interaction = await asyncio.to_thread(_call)
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Помилка запиту до ШІ: {exc}")

        last_interaction = interaction
        steps = list(getattr(interaction, "steps", None) or [])
        function_calls = [s for s in steps if getattr(s, "type", None) == "function_call"]

        if not function_calls:
            out_text = (getattr(interaction, "output_text", None) or "").strip()
            sorted_items = _compute_dependencies_and_sort(drafts)
            if not out_text:
                out_text = (
                    f"Підготував чернеток: {len(sorted_items)}."
                    if sorted_items
                    else "Готово."
                )
            return AiWorkspaceResponse(
                answer_text=out_text,
                model_used=chosen_model,
                items=sorted_items,
            )

        function_results: List[Dict[str, Any]] = []
        for fc in function_calls:
            fc_id = getattr(fc, "id", "")
            fc_name = getattr(fc, "name", "")
            fc_args = getattr(fc, "arguments", None) or {}
            if not isinstance(fc_args, dict):
                fc_args = {}
            res_data = await _dispatch_workspace_tool(
                db, current_user, fc_name, fc_args, drafts, today_date
            )
            function_results.append(
                {
                    "type": "function_result",
                    "name": fc_name,
                    "call_id": fc_id,
                    "result": [
                        {
                            "type": "text",
                            "text": json.dumps(res_data, ensure_ascii=False, default=str),
                        }
                    ],
                }
            )

        current_input = function_results
        previous_id = getattr(interaction, "id", None)

    sorted_items = _compute_dependencies_and_sort(drafts)
    fallback = (getattr(last_interaction, "output_text", None) or "").strip()
    return AiWorkspaceResponse(
        answer_text=fallback
        or (f"Досягнуто ліміт кроків. Підготовлено чернеток: {len(sorted_items)}." if sorted_items else "Запит занадто складний — спробуй розбити на дві частини."),
        model_used=chosen_model,
        items=sorted_items,
    )
