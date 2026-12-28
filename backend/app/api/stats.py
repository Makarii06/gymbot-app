from datetime import date, timedelta
from typing import Literal, Optional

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
from app.services.exercises import L1_ORDER

router = APIRouter(prefix="/api/stats", tags=["Stats"])

ROLE_PRIORITY = {"primary": 3, "secondary": 2, "stabilizer": 1}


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
    mode: Literal["weighted", "primary_only"] = "weighted",
    group_by_parent: bool = True,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Повертає навантаження на м'язи за останні N днів (лише DONE, completed, не розминочні підходи).
    Агрегація до батьківських груп виконується строго за правилом MAX на підхід (не сума!).
    Режими:
      - weighted: ефективний обсяг за activation_weight
      - primary_only: тільки прямі підходи (role == 'primary' -> 1.0, secondary/stabilizer -> 0.0)
    """
    target_user_id, cutoff_date = await _resolve_target_user_and_cutoff(db, current_user, student_id)
    date_from = date.today() - timedelta(days=days)
    if cutoff_date and cutoff_date > date_from:
        date_from = cutoff_date

    # Завантажуємо ієрархію м'язів
    all_groups_res = await db.execute(select(MuscleGroup).order_by(MuscleGroup.id))
    all_groups = all_groups_res.scalars().all()
    groups_by_id = {g.id: g for g in all_groups}
    children_by_parent: dict[Optional[int], list[MuscleGroup]] = {}
    for g in all_groups:
        children_by_parent.setdefault(g.parent_group_id, []).append(g)

    subtree_leaf_ids: dict[int, set[int]] = {}

    def collect_leaves(node_id: int) -> set[int]:
        if node_id in subtree_leaf_ids:
            return subtree_leaf_ids[node_id]
        children = children_by_parent.get(node_id, [])
        if not children:
            leaves = {node_id}
        else:
            leaves = set()
            for ch in children:
                leaves.update(collect_leaves(ch.id))
        subtree_leaf_ids[node_id] = leaves
        return leaves

    for g in all_groups:
        collect_leaves(g.id)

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

    totals: dict[int, dict[str, float]] = {
        g.id: {"total": 0.0, "primary": 0.0, "secondary": 0.0, "stabilizer": 0.0}
        for g in all_groups
    }

    for s in sets:
        exercise = s.session_exercise.exercise if s.session_exercise else None
        if not exercise or not exercise.muscles:
            continue

        ex_muscles = [em for em in exercise.muscles if em.muscle_group_id in groups_by_id]
        if not ex_muscles:
            continue

        for g in all_groups:
            leaves = subtree_leaf_ids[g.id]
            matched = [em for em in ex_muscles if em.muscle_group_id in leaves]
            if not matched:
                continue

            if mode == "primary_only":
                if any(em.role == "primary" for em in matched):
                    totals[g.id]["total"] += 1.0
                    totals[g.id]["primary"] += 1.0
            else:
                winner = max(
                    matched,
                    key=lambda em: (float(em.activation_weight), ROLE_PRIORITY.get(em.role, 0)),
                )
                w = float(winner.activation_weight)
                totals[g.id]["total"] += w
                if winner.role in ("primary", "secondary", "stabilizer"):
                    totals[g.id][winner.role] += w

    def _round_stats(raw: dict[str, float]) -> dict[str, float]:
        return {
            "total": round(raw["total"], 2),
            "primary": round(raw["primary"], 2),
            "secondary": round(raw["secondary"], 2),
            "stabilizer": round(raw["stabilizer"], 2),
        }

    def build_node(g: MuscleGroup) -> dict:
        stats = _round_stats(totals[g.id])
        child_nodes = [build_node(ch) for ch in children_by_parent.get(g.id, [])]
        return {
            "muscle_group_id": g.id,
            "slug": g.slug,
            "name": g.name,
            "body_region": g.body_region,
            "view_side": g.view_side,
            "total": stats["total"],
            "primary": stats["primary"],
            "secondary": stats["secondary"],
            "stabilizer": stats["stabilizer"],
            "children": child_nodes,
        }

    l1_groups_raw = children_by_parent.get(None, [])
    order_index = {slug: idx for idx, slug in enumerate(L1_ORDER)}
    l1_groups_sorted = sorted(l1_groups_raw, key=lambda g: order_index.get(g.slug, 999))
    groups_tree = [build_node(g) for g in l1_groups_sorted]

    leaf_loads: dict[str, dict[str, float]] = {}
    leaf_nodes: list[MuscleGroup] = []
    for g in all_groups:
        if not children_by_parent.get(g.id):
            leaf_nodes.append(g)
            leaf_loads[g.slug] = _round_stats(totals[g.id])

    max_l1_load = max((g["total"] for g in groups_tree), default=0.0)

    target_nodes = l1_groups_sorted if group_by_parent else leaf_nodes
    result_list = []
    for g in target_nodes:
        st = _round_stats(totals[g.id])
        if st["total"] > 0:
            result_list.append(
                {
                    "muscle_group_id": g.id,
                    "slug": g.slug,
                    "muscle_name": g.name,
                    "set_count": st["total"],
                    "primary": st["primary"],
                    "secondary": st["secondary"],
                    "stabilizer": st["stabilizer"],
                }
            )
    result_list.sort(key=lambda x: x["set_count"], reverse=True)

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
        "mode": mode,
        "group_by_parent": group_by_parent,
        "session_count": session_count,
        "total_working_sets": len(sets),
        "max_l1_load": round(max_l1_load, 2),
        "groups": groups_tree,
        "leaf_loads": leaf_loads,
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


@router.get("/exercise-history/{exercise_id}")
async def get_exercise_history(
    exercise_id: int,
    student_id: Optional[int] = None,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Повертає історію виконань вправи та зведені KPI (макс. вага, 1RM, тоннаж / макс. та сумарний час).
    Враховує обмеження доступу тренера can_view_history_after.
    """
    target_user_id, cutoff_date = await _resolve_target_user_and_cutoff(db, current_user, student_id)

    ex_res = await db.execute(select(Exercise).where(Exercise.id == exercise_id))
    exercise = ex_res.scalar_one_or_none()
    if not exercise:
        raise HTTPException(status_code=404, detail="Вправу не знайдено")

    query = (
        select(SessionExercise, TrainingSession)
        .join(TrainingSession, SessionExercise.session_id == TrainingSession.id)
        .options(selectinload(SessionExercise.sets))
        .where(
            TrainingSession.owner_id == target_user_id,
            TrainingSession.status == "DONE",
            SessionExercise.exercise_id == exercise_id,
        )
        .order_by(TrainingSession.planned_date.desc(), TrainingSession.id.desc())
    )
    if cutoff_date:
        query = query.where(TrainingSession.planned_date >= cutoff_date)

    res = await db.execute(query)

    total_sessions = 0
    total_working_sets = 0
    max_weight = 0.0
    estimated_1rm = 0.0
    best_set_weight = 0.0
    best_set_reps = 0
    best_session_volume = 0.0
    max_duration_sec = 0
    total_duration_sec = 0

    history: list[dict] = []

    for se, sess in res.all():
        completed_sets = [s for s in sorted(se.sets, key=lambda x: x.position) if s.completed]
        if not completed_sets:
            continue

        total_sessions += 1
        session_volume = 0.0
        sets_payload: list[dict] = []

        for s in completed_sets:
            reps = s.actual_reps if s.actual_reps is not None else s.planned_reps
            weight_dec = s.actual_weight if s.actual_weight is not None else s.planned_weight
            weight = float(weight_dec) if weight_dec is not None else None
            dur = s.actual_duration_sec if s.actual_duration_sec is not None else s.planned_duration_sec
            rpe_dec = s.actual_rpe if s.actual_rpe is not None else s.planned_rpe
            rpe = float(rpe_dec) if rpe_dec is not None else None

            sets_payload.append(
                {
                    "position": s.position,
                    "reps": reps,
                    "weight": weight,
                    "duration_sec": dur,
                    "rpe": rpe,
                    "is_warmup": bool(s.is_warmup),
                }
            )

            if s.is_warmup:
                continue

            total_working_sets += 1
            w_val = weight or 0.0
            r_val = reps or 0
            d_val = dur or 0

            if w_val > max_weight:
                max_weight = w_val
            if w_val > 0 and r_val > 0:
                one_rm = w_val if r_val == 1 else w_val * (1.0 + r_val / 30.0)
                if one_rm > estimated_1rm:
                    estimated_1rm = one_rm
                if w_val > best_set_weight or (w_val == best_set_weight and r_val > best_set_reps):
                    best_set_weight = w_val
                    best_set_reps = r_val
                session_volume += w_val * r_val
            elif r_val > best_set_reps and best_set_weight == 0.0:
                best_set_reps = r_val

            if d_val > max_duration_sec:
                max_duration_sec = d_val
            total_duration_sec += d_val

        if session_volume > best_session_volume:
            best_session_volume = session_volume

        if len(history) < limit:
            history.append(
                {
                    "session_id": sess.id,
                    "date": sess.planned_date.isoformat(),
                    "session_title": sess.title,
                    "sets": sets_payload,
                }
            )

    return {
        "exercise_id": exercise_id,
        "tracking_type": exercise.tracking_type,
        "summary": {
            "total_sessions": total_sessions,
            "total_working_sets": total_working_sets,
            "max_weight": round(max_weight, 2),
            "estimated_1rm": round(estimated_1rm, 1),
            "best_set_weight": round(best_set_weight, 2),
            "best_set_reps": best_set_reps,
            "best_session_volume": round(best_session_volume, 1),
            "max_duration_sec": max_duration_sec,
            "total_duration_sec": total_duration_sec,
        },
        "history": history,
    }
