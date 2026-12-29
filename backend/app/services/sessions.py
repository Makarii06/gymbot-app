from datetime import date, datetime, timedelta
from typing import Dict, List, Optional, Set

from fastapi import HTTPException
from sqlalchemy import and_, desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    Exercise,
    ExerciseMuscle,
    ExerciseTag,
    MuscleGroup,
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


def session_list_summary_options():
    return [
        selectinload(TrainingSession.exercises).selectinload(SessionExercise.sets),
        selectinload(TrainingSession.exercises)
        .selectinload(SessionExercise.exercise)
        .selectinload(Exercise.muscles)
        .selectinload(ExerciseMuscle.muscle_group),
    ]


def apply_session_duration(
    session: TrainingSession,
    duration_minutes: Optional[int],
    reference_today: date,
) -> None:
    """Встановлює або очищає тривалість сесії через пару started_at / finished_at."""
    if duration_minutes is None or duration_minutes <= 0:
        session.started_at = None
        return

    end_dt = session.finished_at
    if end_dt is None:
        if session.planned_date == reference_today:
            end_dt = datetime.utcnow()
        else:
            end_dt = datetime(
                session.planned_date.year,
                session.planned_date.month,
                session.planned_date.day,
                12,
                0,
            )
    session.finished_at = end_dt
    session.started_at = end_dt - timedelta(minutes=duration_minutes)


async def serialize_session_summary_list(
    db: AsyncSession,
    sessions: List[TrainingSession],
) -> List[dict]:
    """Серіалізує список сесій із легкими зведеними полями (вправи, підходи, топ-м'язи, highlights)."""
    if not sessions:
        return []

    mg_res = await db.execute(select(MuscleGroup))
    all_groups = mg_res.scalars().all()
    groups_by_id: dict[int, MuscleGroup] = {g.id: g for g in all_groups}

    l1_cache: dict[int, Optional[MuscleGroup]] = {}

    def l1_root_for(group_id: int) -> Optional[MuscleGroup]:
        if group_id in l1_cache:
            return l1_cache[group_id]
        cur = groups_by_id.get(group_id)
        visited: set[int] = set()
        while cur is not None and cur.parent_group_id is not None:
            if cur.id in visited:
                break
            visited.add(cur.id)
            parent = groups_by_id.get(cur.parent_group_id)
            if parent is None:
                break
            cur = parent
        l1_cache[group_id] = cur
        return cur

    items: List[dict] = []
    for s in sessions:
        ordered_ex = sorted(s.exercises, key=lambda x: x.position)
        exercise_names = [se.exercise.name for se in ordered_ex if se.exercise]
        total_sets_count = 0
        completed_sets_count = 0
        working_sets_count = 0
        leaf_totals: dict[str, float] = {}
        l1_totals: dict[int, float] = {}

        for se in ordered_ex:
            all_sets = se.sets
            total_sets_count += len(all_sets)
            completed_sets_count += sum(1 for st in all_sets if st.completed)

            if s.status == "DONE":
                work_sets = [st for st in all_sets if st.completed and not st.is_warmup]
                if not work_sets:
                    work_sets = [st for st in all_sets if not st.is_warmup]
            else:
                work_sets = [st for st in all_sets if not st.is_warmup and not st.is_extra]

            working_sets_count += len(work_sets)
            if not work_sets or not se.exercise or not se.exercise.muscles:
                continue

            em_list = [em for em in se.exercise.muscles if em.muscle_group_id in groups_by_id]
            if not em_list:
                continue

            set_count = len(work_sets)
            # По листках (кожен підхід додає activation_weight)
            per_set_l1_max: dict[int, float] = {}
            for em in em_list:
                w = float(em.activation_weight)
                mg = em.muscle_group or groups_by_id.get(em.muscle_group_id)
                if mg and mg.slug:
                    leaf_totals[mg.slug] = leaf_totals.get(mg.slug, 0.0) + w * set_count
                root = l1_root_for(em.muscle_group_id)
                if root is not None:
                    prev_max = per_set_l1_max.get(root.id, 0.0)
                    if w > prev_max:
                        per_set_l1_max[root.id] = w

            for root_id, max_w in per_set_l1_max.items():
                l1_totals[root_id] = l1_totals.get(root_id, 0.0) + max_w * set_count

        top_muscles = [
            groups_by_id[gid].name
            for gid, val in sorted(l1_totals.items(), key=lambda kv: kv[1], reverse=True)
            if val > 0 and gid in groups_by_id
        ][:3]

        muscle_highlights: dict[str, float] = {}
        if leaf_totals:
            max_leaf = max(leaf_totals.values())
            if max_leaf > 0:
                for slug, val in leaf_totals.items():
                    if val > 0:
                        muscle_highlights[slug] = round(max(0.22, val / max_leaf), 3)

        items.append(
            {
                "id": s.id,
                "owner_id": s.owner_id,
                "trainer_id": s.trainer_id,
                "source_workout_day_id": s.source_workout_day_id,
                "title": s.title,
                "description": s.description,
                "status": s.status,
                "planned_date": s.planned_date,
                "rest_duration_seconds": s.rest_duration_seconds,
                "is_editable_by_student": s.is_editable_by_student,
                "reviewed_at": s.reviewed_at,
                "student_feedback_rating": s.student_feedback_rating,
                "student_feedback_comment": s.student_feedback_comment,
                "started_at": s.started_at,
                "finished_at": s.finished_at,
                "created_at": s.created_at,
                "exercise_count": len(ordered_ex),
                "working_sets_count": working_sets_count,
                "completed_sets_count": completed_sets_count,
                "total_sets_count": total_sets_count,
                "exercise_names": exercise_names,
                "top_muscles": top_muscles,
                "muscle_highlights": muscle_highlights,
            }
        )
    return items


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
