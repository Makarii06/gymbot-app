from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user
from app.database import get_db
from app.models import (
    Exercise,
    ExerciseMuscle,
    MuscleGroup,
    SessionExercise,
    SessionExerciseSet,
    TrainerRelationship,
    TrainingSession,
    User,
)

router = APIRouter(prefix="/api/stats", tags=["Stats"])


async def _resolve_target_user_and_cutoff(
    db: AsyncSession,
    current_user: User,
    student_id: Optional[int],
) -> tuple[int, Optional[date]]:
    if not student_id or student_id == current_user.id:
        return current_user.id, None

    res = await db.execute(
        select(TrainerRelationship).where(
            TrainerRelationship.trainer_id == current_user.id,
            TrainerRelationship.student_id == student_id,
            TrainerRelationship.status == "ACTIVE",
        )
    )
    rel = res.scalar_one_or_none()
    if not rel:
        raise HTTPException(status_code=403, detail="Not your student")
    return student_id, rel.can_view_history_after


@router.get("/muscle-load")
async def get_muscle_load(
    days: int = 7,
    student_id: Optional[int] = None,
    group_by_parent: bool = False,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Повертає кількість виконаних нерозминочних підходів по групах м'язів за останні N днів.
    Фільтрує за planned_date (щоб минулі тренування не спотворювали тижневу статистику).
    """
    target_user_id, cutoff_date = await _resolve_target_user_and_cutoff(db, current_user, student_id)
    date_from = date.today() - timedelta(days=days)
    if cutoff_date and cutoff_date > date_from:
        date_from = cutoff_date

    # Завантажуємо довідник м'язів для мапінгу до кореневих груп
    all_groups_res = await db.execute(select(MuscleGroup))
    groups_by_id = {g.id: g for g in all_groups_res.scalars().all()}

    def resolve_root_group(mg: MuscleGroup) -> MuscleGroup:
        cur = mg
        seen = set()
        while cur.parent_group_id and cur.parent_group_id in groups_by_id and cur.id not in seen:
            seen.add(cur.id)
            cur = groups_by_id[cur.parent_group_id]
        return cur

    sets_result = await db.execute(
        select(SessionExerciseSet)
        .join(SessionExercise, SessionExerciseSet.session_exercise_id == SessionExercise.id)
        .join(TrainingSession, SessionExercise.session_id == TrainingSession.id)
        .where(
            TrainingSession.owner_id == target_user_id,
            TrainingSession.status == "DONE",
            SessionExerciseSet.completed == True,
            SessionExerciseSet.is_warmup == False,
            TrainingSession.planned_date >= date_from,
        )
        .options(
            selectinload(SessionExerciseSet.session_exercise)
            .selectinload(SessionExercise.exercise)
            .selectinload(Exercise.muscles)
            .selectinload(ExerciseMuscle.muscle_group)
        )
    )
    sets = sets_result.scalars().unique().all()

    muscle_load: dict[int, dict] = {}
    for s in sets:
        exercise = s.session_exercise.exercise if s.session_exercise else None
        if not exercise:
            continue

        # Уникаємо подвійного підрахунку, якщо одна вправа зачіпає кілька підгруп одного кореня
        counted_ids_for_set: set[int] = set()
        for em in exercise.muscles:
            mg = em.muscle_group
            if not mg:
                continue
            target_mg = resolve_root_group(mg) if group_by_parent else mg
            if target_mg.id in counted_ids_for_set:
                continue
            counted_ids_for_set.add(target_mg.id)

            if target_mg.id not in muscle_load:
                muscle_load[target_mg.id] = {
                    "muscle_group_id": target_mg.id,
                    "muscle_name": target_mg.name,
                    "set_count": 0,
                }
            muscle_load[target_mg.id]["set_count"] += 1

    result_list = sorted(muscle_load.values(), key=lambda x: x["set_count"], reverse=True)

    sessions_result = await db.execute(
        select(func.count(TrainingSession.id)).where(
            TrainingSession.owner_id == target_user_id,
            TrainingSession.status == "DONE",
            TrainingSession.planned_date >= date_from,
        )
    )
    session_count = sessions_result.scalar() or 0

    return {
        "days": days,
        "group_by_parent": group_by_parent,
        "session_count": session_count,
        "muscle_loads": result_list,
    }


@router.get("/overview")
async def get_stats_overview(
    student_id: Optional[int] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target_user_id, cutoff_date = await _resolve_target_user_and_cutoff(db, current_user, student_id)

    sessions_filters = [
        TrainingSession.owner_id == target_user_id,
        TrainingSession.status == "DONE",
    ]
    if cutoff_date:
        sessions_filters.append(TrainingSession.planned_date >= cutoff_date)

    total_sessions = await db.execute(select(func.count(TrainingSession.id)).where(*sessions_filters))

    sets_filters = [
        TrainingSession.owner_id == target_user_id,
        TrainingSession.status == "DONE",
        SessionExerciseSet.completed == True,
        SessionExerciseSet.is_warmup == False,
    ]
    if cutoff_date:
        sets_filters.append(TrainingSession.planned_date >= cutoff_date)

    total_sets = await db.execute(
        select(func.count(SessionExerciseSet.id))
        .join(SessionExercise, SessionExerciseSet.session_exercise_id == SessionExercise.id)
        .join(TrainingSession, SessionExercise.session_id == TrainingSession.id)
        .where(*sets_filters)
    )

    week_from = date.today() - timedelta(days=7)
    if cutoff_date and cutoff_date > week_from:
        week_from = cutoff_date

    week_sessions = await db.execute(
        select(func.count(TrainingSession.id)).where(
            TrainingSession.owner_id == target_user_id,
            TrainingSession.status == "DONE",
            TrainingSession.planned_date >= week_from,
        )
    )

    return {
        "total_sessions": total_sessions.scalar() or 0,
        "total_sets": total_sets.scalar() or 0,
        "week_sessions": week_sessions.scalar() or 0,
    }


@router.get("/performed-exercises")
async def get_performed_exercises(
    student_id: Optional[int] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Повертає унікальні вправи з виконаних тренувань користувача (або учня з урахуванням cutoff)."""
    target_user_id, cutoff_date = await _resolve_target_user_and_cutoff(db, current_user, student_id)

    query = (
        select(Exercise.id, Exercise.name)
        .join(SessionExercise, SessionExercise.exercise_id == Exercise.id)
        .join(TrainingSession, SessionExercise.session_id == TrainingSession.id)
        .where(
            TrainingSession.owner_id == target_user_id,
            TrainingSession.status == "DONE",
        )
        .distinct()
        .order_by(Exercise.name.asc())
    )
    if cutoff_date:
        query = query.where(TrainingSession.planned_date >= cutoff_date)

    res = await db.execute(query)
    return [{"id": row[0], "name": row[1]} for row in res.all()]


@router.get("/exercise-progress/{exercise_id}")
async def get_exercise_progress(
    exercise_id: int,
    student_id: Optional[int] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Повертає динаміку прогресу (макс. вага, тоннаж, макс. повтори/час) по конкретній вправі."""
    target_user_id, cutoff_date = await _resolve_target_user_and_cutoff(db, current_user, student_id)

    query = (
        select(SessionExercise, TrainingSession)
        .join(TrainingSession, SessionExercise.session_id == TrainingSession.id)
        .options(selectinload(SessionExercise.sets))
        .where(
            TrainingSession.owner_id == target_user_id,
            TrainingSession.status == "DONE",
            SessionExercise.exercise_id == exercise_id,
        )
        .order_by(TrainingSession.planned_date.asc(), TrainingSession.id.asc())
    )
    if cutoff_date:
        query = query.where(TrainingSession.planned_date >= cutoff_date)

    res = await db.execute(query)
    points_by_date: dict[str, dict] = {}
    for se, sess in res.all():
        work_sets = [s for s in se.sets if s.completed and not s.is_warmup]
        if not work_sets:
            continue

        d_key = sess.planned_date.isoformat()
        if d_key not in points_by_date:
            points_by_date[d_key] = {
                "date": d_key,
                "session_title": sess.title,
                "max_weight": 0.0,
                "total_volume": 0.0,
                "best_reps": 0,
                "max_duration_sec": 0,
                "set_count": 0,
            }
        entry = points_by_date[d_key]
        for s in work_sets:
            reps = s.actual_reps if s.actual_reps is not None else (s.planned_reps or 0)
            weight_dec = s.actual_weight if s.actual_weight is not None else s.planned_weight
            weight = float(weight_dec) if weight_dec is not None else 0.0
            dur = s.actual_duration_sec if s.actual_duration_sec is not None else (s.planned_duration_sec or 0)

            entry["max_weight"] = max(entry["max_weight"], weight)
            entry["best_reps"] = max(entry["best_reps"], reps)
            entry["max_duration_sec"] = max(entry["max_duration_sec"], dur)
            entry["total_volume"] += weight * reps
            entry["set_count"] += 1

    return list(points_by_date.values())
