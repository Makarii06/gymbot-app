from datetime import date
from typing import Dict, List, Optional, Set

from fastapi import HTTPException
from sqlalchemy import and_, desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    Exercise,
    ExerciseMuscle,
    ExerciseTag,
    SessionExercise,
    SessionExerciseSet,
    TrainerRelationship,
    TrainingSession,
    User,
    WorkoutDay,
    WorkoutExercise,
    WorkoutSetTemplate,
)
from app.services.exercises import (
    build_exercise_dict,
    get_personal_notes_map,
    get_saved_source_ids,
)


def session_detail_options():
    return [
        selectinload(TrainingSession.exercises).selectinload(SessionExercise.sets),
        selectinload(TrainingSession.exercises)
        .selectinload(SessionExercise.exercise)
        .selectinload(Exercise.exercise_tags)
        .selectinload(ExerciseTag.tag),
        selectinload(TrainingSession.exercises)
        .selectinload(SessionExercise.exercise)
        .selectinload(Exercise.muscles)
        .selectinload(ExerciseMuscle.muscle_group),
        selectinload(TrainingSession.exercises)
        .selectinload(SessionExercise.exercise)
        .selectinload(Exercise.media),
    ]


async def get_session_with_access(
    db: AsyncSession,
    session_id: int,
    current_user: User,
    *,
    detail: bool = False,
) -> TrainingSession:
    query = select(TrainingSession).where(TrainingSession.id == session_id)
    if detail:
        query = query.options(*session_detail_options())

    result = await db.execute(query)
    session = result.scalars().unique().one_or_none()
    if not session:
        raise HTTPException(status_code=404, detail="Сесію не знайдено")

    if session.owner_id == current_user.id:
        return session

    # Перевіряємо активний зв'язок тренера та обмеження can_view_history_after
    rel_result = await db.execute(
        select(TrainerRelationship).where(
            and_(
                TrainerRelationship.trainer_id == current_user.id,
                TrainerRelationship.student_id == session.owner_id,
                TrainerRelationship.status == "ACTIVE",
            )
        )
    )
    rel = rel_result.scalar_one_or_none()
    if not rel:
        raise HTTPException(status_code=403, detail="Доступ заборонено")

    if rel.can_view_history_after and session.planned_date < rel.can_view_history_after:
        raise HTTPException(
            status_code=403,
            detail="Учень обмежив перегляд тренувань до дати початку співпраці",
        )

    return session


def check_plan_edit_permission(session: TrainingSession, current_user: User) -> None:
    """
    Перевіряє право змінювати структуру та планові параметри тренування.
    Якщо сесія призначена тренером (trainer_id IS NOT NULL), план редагує лише тренер.
    Учень завжди може записувати фактичні результати й додавати/видаляти свої додаткові підходи (is_extra).
    """
    if session.owner_id == current_user.id and session.trainer_id is not None:
        raise HTTPException(
            status_code=403,
            detail="План цього тренування редагує тренер",
        )


async def get_last_sets_map(
    db: AsyncSession,
    owner_id: int,
    exercise_ids: List[int],
    exclude_session_id: int,
    before_date: Optional[date] = None,
) -> Dict[int, List[dict]]:
    """Повертає виконані підходи з останньої завершеної сесії для кожної вправи."""
    if not exercise_ids:
        return {}

    query = (
        select(SessionExercise, TrainingSession.planned_date)
        .join(TrainingSession, SessionExercise.session_id == TrainingSession.id)
        .options(selectinload(SessionExercise.sets))
        .where(
            TrainingSession.owner_id == owner_id,
            TrainingSession.status == "DONE",
            TrainingSession.id != exclude_session_id,
            SessionExercise.exercise_id.in_(exercise_ids),
        )
        .order_by(desc(TrainingSession.planned_date), desc(TrainingSession.id))
    )
    if before_date:
        query = query.where(TrainingSession.planned_date <= before_date)

    res = await db.execute(query)
    last_map: Dict[int, List[dict]] = {}
    for se, planned_dt in res.all():
        if se.exercise_id in last_map:
            continue
        completed_sets = [
            s for s in sorted(se.sets, key=lambda x: x.position) if s.completed and not s.is_warmup
        ]
        if not completed_sets:
            completed_sets = [s for s in sorted(se.sets, key=lambda x: x.position) if s.completed]
        if not completed_sets:
            continue
        last_map[se.exercise_id] = [
            {
                "reps": s.actual_reps if s.actual_reps is not None else s.planned_reps,
                "weight": float(s.actual_weight)
                if s.actual_weight is not None
                else (float(s.planned_weight) if s.planned_weight is not None else None),
                "duration_sec": s.actual_duration_sec
                if s.actual_duration_sec is not None
                else s.planned_duration_sec,
                "rpe": float(s.actual_rpe)
                if s.actual_rpe is not None
                else (float(s.planned_rpe) if s.planned_rpe is not None else None),
                "is_warmup": s.is_warmup,
                "date": planned_dt.isoformat(),
            }
            for s in completed_sets
        ]
    return last_map


async def serialize_session_detail(
    db: AsyncSession,
    session: TrainingSession,
    viewer: User,
) -> dict:
    exercise_ids = [se.exercise_id for se in session.exercises]
    notes_map = await get_personal_notes_map(db, viewer.id, exercise_ids)
    saved_ids: Set[int] = await get_saved_source_ids(db, viewer.id)
    last_sets_map = await get_last_sets_map(
        db,
        owner_id=session.owner_id,
        exercise_ids=exercise_ids,
        exclude_session_id=session.id,
        before_date=session.planned_date,
    )

    exercises_data = []
    for se in sorted(session.exercises, key=lambda x: x.position):
        ex_dict = (
            build_exercise_dict(se.exercise, notes_map, saved_ids)
            if se.exercise
            else None
        )
        exercises_data.append(
            {
                "id": se.id,
                "session_id": se.session_id,
                "exercise_id": se.exercise_id,
                "position": se.position,
                "note": se.note,
                "sets": sorted(se.sets, key=lambda s: s.position),
                "exercise": ex_dict,
                "last_sets": last_sets_map.get(se.exercise_id, []),
            }
        )

    return {
        "id": session.id,
        "owner_id": session.owner_id,
        "trainer_id": session.trainer_id,
        "source_workout_day_id": session.source_workout_day_id,
        "title": session.title,
        "description": session.description,
        "status": session.status,
        "planned_date": session.planned_date,
        "rest_duration_seconds": session.rest_duration_seconds,
        "is_editable_by_student": session.is_editable_by_student,
        "reviewed_at": session.reviewed_at,
        "student_feedback_rating": session.student_feedback_rating,
        "student_feedback_comment": session.student_feedback_comment,
        "started_at": session.started_at,
        "finished_at": session.finished_at,
        "created_at": session.created_at,
        "exercises": exercises_data,
    }


async def save_session_as_template(
    db: AsyncSession,
    session: TrainingSession,
    current_user: User,
) -> WorkoutDay:
    """Зберігає тренувальну сесію як самостійний шаблон WorkoutDay (копіює лише planned_* поля)."""
    day = WorkoutDay(
        owner_id=current_user.id,
        program_id=None,
        position=None,
        title=session.title,
        description=session.description,
    )
    db.add(day)
    await db.flush()

    for se in sorted(session.exercises, key=lambda x: x.position):
        we = WorkoutExercise(
            workout_day_id=day.id,
            exercise_id=se.exercise_id,
            position=se.position,
            note=se.note,
        )
        db.add(we)
        await db.flush()

        sorted_sets = sorted(se.sets, key=lambda x: x.position)
        planned_sets = [s for s in sorted_sets if not s.is_extra]
        sets_to_copy = planned_sets if planned_sets else sorted_sets
        for s in sets_to_copy:
            db.add(
                WorkoutSetTemplate(
                    workout_exercise_id=we.id,
                    position=s.position,
                    target_reps=s.planned_reps if not s.is_extra else s.actual_reps,
                    target_reps_max=s.planned_reps_max if not s.is_extra else None,
                    target_weight=s.planned_weight if not s.is_extra else s.actual_weight,
                    target_duration_sec=s.planned_duration_sec if not s.is_extra else s.actual_duration_sec,
                    target_rpe=s.planned_rpe if not s.is_extra else s.actual_rpe,
                    is_warmup=s.is_warmup,
                )
            )

    await db.commit()
    await db.refresh(day)
    return day
