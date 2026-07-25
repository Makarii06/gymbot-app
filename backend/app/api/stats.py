from datetime import datetime, timedelta, date
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload
from typing import List, Optional

from app.database import get_db
from app.auth import get_current_user
from app.models import (
    User, TrainingSession, SessionExercise,
    SessionExerciseSet, Exercise, ExerciseMuscle, MuscleGroup
)

router = APIRouter(prefix="/api/stats", tags=["Stats"])


@router.get("/muscle-load")
async def get_muscle_load(
    days: int = 7,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Повертає навантаження на групи м'язів за останні N днів.
    Бере нерозминочні виконані підходи → вправи → групи м'язів з коефіцієнтами.
    Коефіцієнти сумуються за кожен підхід.
    """
    date_from = datetime.utcnow() - timedelta(days=days)

    # Знаходимо всі виконані нерозминочні підходи за period
    # JOIN: SessionExerciseSet → SessionExercise → TrainingSession
    sets_result = await db.execute(
        select(SessionExerciseSet)
        .join(SessionExercise, SessionExerciseSet.session_exercise_id == SessionExercise.id)
        .join(TrainingSession, SessionExercise.session_id == TrainingSession.id)
        .where(
            TrainingSession.owner_id == current_user.id,
            TrainingSession.status == "DONE",
            SessionExerciseSet.completed == True,
            SessionExerciseSet.is_warmup == False,
            TrainingSession.finished_at >= date_from,
        )
        .options(
            selectinload(SessionExerciseSet.session_exercise)
            .selectinload(SessionExercise.exercise)
            .selectinload(Exercise.muscles)
            .selectinload(ExerciseMuscle.muscle_group)
        )
    )
    sets = sets_result.scalars().unique().all()

    # Агрегуємо навантаження по групах м'язів
    muscle_load: dict[int, dict] = {}
    for s in sets:
        exercise = s.session_exercise.exercise if s.session_exercise else None
        if not exercise:
            continue
        for em in exercise.muscles:
            mg = em.muscle_group
            if not mg:
                continue
            mid = mg.id
            if mid not in muscle_load:
                muscle_load[mid] = {
                    "muscle_group_id": mid,
                    "muscle_name": mg.name,
                    "total_load": 0.0,
                    "set_count": 0,
                }
            muscle_load[mid]["total_load"] += float(em.coefficient)
            muscle_load[mid]["set_count"] += 1

    # Сортуємо за навантаженням (спадання)
    result_list = sorted(muscle_load.values(), key=lambda x: x["total_load"], reverse=True)

    # Також повертаємо кількість тренувань
    sessions_result = await db.execute(
        select(func.count(TrainingSession.id)).where(
            TrainingSession.owner_id == current_user.id,
            TrainingSession.status == "DONE",
            TrainingSession.finished_at >= date_from,
        )
    )
    session_count = sessions_result.scalar() or 0

    return {
        "days": days,
        "session_count": session_count,
        "muscle_loads": result_list,
    }


@router.get("/overview")
async def get_stats_overview(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Загальна статистика: total sessions, total sets, etc."""
    total_sessions = await db.execute(
        select(func.count(TrainingSession.id)).where(
            TrainingSession.owner_id == current_user.id,
            TrainingSession.status == "DONE",
        )
    )

    total_sets = await db.execute(
        select(func.count(SessionExerciseSet.id))
        .join(SessionExercise, SessionExerciseSet.session_exercise_id == SessionExercise.id)
        .join(TrainingSession, SessionExercise.session_id == TrainingSession.id)
        .where(
            TrainingSession.owner_id == current_user.id,
            SessionExerciseSet.completed == True,
            SessionExerciseSet.is_warmup == False,
        )
    )

    # Last 7 days sessions
    week_ago = datetime.utcnow() - timedelta(days=7)
    week_sessions = await db.execute(
        select(func.count(TrainingSession.id)).where(
            TrainingSession.owner_id == current_user.id,
            TrainingSession.status == "DONE",
            TrainingSession.finished_at >= week_ago,
        )
    )

    return {
        "total_sessions": total_sessions.scalar() or 0,
        "total_sets": total_sets.scalar() or 0,
        "week_sessions": week_sessions.scalar() or 0,
    }
