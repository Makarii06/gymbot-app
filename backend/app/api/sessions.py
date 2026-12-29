from datetime import date as date_type, datetime
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Body, Depends, HTTPException, status
from sqlalchemy import and_, desc, select, update as sql_update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user
from app.database import get_db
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
)
from app.schemas import (
    SessionDuplicateRequest,
    SessionExerciseAddRequest,
    SessionExerciseReorderItem,
    SessionExerciseResponse,
    SessionExerciseSetCreate,
    SessionExerciseSetResponse,
    SessionExerciseSetUpdate,
    SessionExerciseUpdate,
    SessionFinishRequest,
    SessionFromDraftCreate,
    TrainingSessionCreate,
    TrainingSessionDetailResponse,
    TrainingSessionResponse,
    TrainingSessionUpdate,
    WorkoutDayResponse,
)
from app.services.exercises import (
    apply_tags_to_exercise,
    build_exercise_dict,
    ensure_exercise_accessible,
    get_personal_notes_map,
    get_saved_source_ids,
    validate_and_normalize_exercise_muscles,
)
from app.services.notifications import notify_session_assigned, notify_session_finished
from app.services.realtime import session_broadcaster
from app.services.sessions import (
    apply_session_duration,
    check_plan_edit_permission,
    get_last_sets_map,
    get_session_with_access,
    save_session_as_template,
    serialize_session_detail,
    serialize_session_summary_list,
    session_detail_options,
    session_list_summary_options,
)

router = APIRouter(prefix="/api/sessions", tags=["Sessions"])


async def _get_session_exercise_or_404(
    db: AsyncSession,
    session_id: int,
    se_id: int,
) -> SessionExercise:
    """Перевіряє, що вправа se_id дійсно належить сесії session_id."""
    res = await db.execute(
        select(SessionExercise).where(
            SessionExercise.id == se_id,
            SessionExercise.session_id == session_id,
        )
    )
    se = res.scalar_one_or_none()
    if not se:
        raise HTTPException(status_code=404, detail="Вправу в сесії не знайдено")
    return se


@router.get("/", response_model=List[TrainingSessionResponse])
async def list_sessions(
    date_from: Optional[date_type] = None,
    date_to: Optional[date_type] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = (
        select(TrainingSession)
        .where(TrainingSession.owner_id == current_user.id)
        .options(*session_list_summary_options())
        .order_by(TrainingSession.planned_date, TrainingSession.created_at)
    )
    if date_from:
        query = query.where(TrainingSession.planned_date >= date_from)
    if date_to:
        query = query.where(TrainingSession.planned_date <= date_to)

    result = await db.execute(query)
    return await serialize_session_summary_list(db, result.scalars().unique().all())


@router.post("/", response_model=TrainingSessionDetailResponse, status_code=201)
async def create_session(
    data: TrainingSessionCreate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    effective_today = data.client_today or date_type.today()
    is_night_yesterday = data.is_night_window and data.planned_date == date_type.fromordinal(
        effective_today.toordinal() - 1
    )
    if data.planned_date < effective_today and not is_night_yesterday:
        status_val = "DONE"
        started_at = None
        finished_at = None
    elif data.start_immediately:
        status_val = "IN_PROGRESS"
        started_at = datetime.utcnow()
        finished_at = None
    else:
        status_val = "PLANNED"
        started_at = None
        finished_at = None

    owner_id = current_user.id
    trainer_id: Optional[int] = None
    student_user: Optional[User] = None
    is_editable = True

    if data.assign_to_student_id:
        rel_result = await db.execute(
            select(TrainerRelationship).where(
                and_(
                    TrainerRelationship.trainer_id == current_user.id,
                    TrainerRelationship.student_id == data.assign_to_student_id,
                    TrainerRelationship.status == "ACTIVE",
                )
            )
        )
        if not rel_result.scalar_one_or_none():
            raise HTTPException(status_code=403, detail="Це не ваш активний учень")

        owner_id = data.assign_to_student_id
        trainer_id = current_user.id
        is_editable = data.is_editable_by_student
        st_res = await db.execute(select(User).where(User.id == data.assign_to_student_id))
        student_user = st_res.scalar_one_or_none()

    workout_day: Optional[WorkoutDay] = None
    if data.from_workout_day_id:
        wd_result = await db.execute(
            select(WorkoutDay)
            .where(
                WorkoutDay.id == data.from_workout_day_id,
                WorkoutDay.owner_id == current_user.id,
            )
            .options(selectinload(WorkoutDay.exercises).selectinload(WorkoutExercise.sets))
        )
        workout_day = wd_result.scalar_one_or_none()
        if not workout_day:
            raise HTTPException(status_code=404, detail="Шаблон тренування не знайдено")

    session = TrainingSession(
        owner_id=owner_id,
        trainer_id=trainer_id,
        source_workout_day_id=data.from_workout_day_id,
        title=data.title,
        planned_date=data.planned_date,
        description=data.description,
        rest_duration_seconds=data.rest_duration_seconds if data.rest_duration_seconds is not None else 90,
        is_editable_by_student=is_editable,
        status=status_val,
        started_at=started_at,
        finished_at=finished_at,
    )
    if status_val == "DONE" and data.duration_minutes is not None and data.duration_minutes > 0:
        apply_session_duration(session, data.duration_minutes, effective_today)
    db.add(session)
    await db.flush()

    if workout_day:
        for we in sorted(workout_day.exercises, key=lambda x: x.position):
            se = SessionExercise(
                session_id=session.id,
                exercise_id=we.exercise_id,
                position=we.position,
                note=we.note,
            )
            db.add(se)
            await db.flush()

            for wst in sorted(we.sets, key=lambda x: x.position):
                db.add(
                    SessionExerciseSet(
                        session_exercise_id=se.id,
                        position=wst.position,
                        planned_reps=wst.target_reps,
                        planned_reps_max=wst.target_reps_max,
                        planned_weight=wst.target_weight,
                        planned_duration_sec=wst.target_duration_sec,
                        planned_rpe=wst.target_rpe,
                        is_warmup=wst.is_warmup,
                        completed=False,
                    )
                )

    await db.commit()

    if data.notify_student and student_user and student_user.tg_id:
        trainer_name = current_user.full_name or current_user.username or "Тренер"
        background_tasks.add_task(
            notify_session_assigned,
            student_user.tg_id,
            trainer_name,
            session.title,
            session.planned_date,
        )

    result = await db.execute(
        select(TrainingSession)
        .where(TrainingSession.id == session.id)
        .options(*session_detail_options())
    )
    loaded = result.scalars().unique().one()
    return await serialize_session_detail(db, loaded, current_user)


@router.post("/from-draft", response_model=TrainingSessionDetailResponse, status_code=201)
async def create_session_from_draft(
    data: SessionFromDraftCreate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    effective_today = data.client_today or date_type.today()
    if data.planned_date < effective_today:
        status_val = "DONE"
        started_at = None
        finished_at = None
    else:
        status_val = "PLANNED"
        started_at = None
        finished_at = None

    owner_id = current_user.id
    trainer_id: Optional[int] = None
    student_user: Optional[User] = None

    if data.assign_to_student_id:
        rel_result = await db.execute(
            select(TrainerRelationship).where(
                and_(
                    TrainerRelationship.trainer_id == current_user.id,
                    TrainerRelationship.student_id == data.assign_to_student_id,
                    TrainerRelationship.status == "ACTIVE",
                )
            )
        )
        if not rel_result.scalar_one_or_none():
            raise HTTPException(status_code=403, detail="Це не ваш активний учень")

        owner_id = data.assign_to_student_id
        trainer_id = current_user.id
        st_res = await db.execute(select(User).where(User.id == data.assign_to_student_id))
        student_user = st_res.scalar_one_or_none()

    if data.source_workout_day_id is not None:
        wd_result = await db.execute(
            select(WorkoutDay.id).where(
                WorkoutDay.id == data.source_workout_day_id,
                WorkoutDay.owner_id == current_user.id,
            )
        )
        if wd_result.scalar_one_or_none() is None:
            raise HTTPException(status_code=404, detail="Шаблон тренування не знайдено")

    session = TrainingSession(
        owner_id=owner_id,
        trainer_id=trainer_id,
        source_workout_day_id=data.source_workout_day_id,
        title=data.title.strip(),
        planned_date=data.planned_date,
        description=data.description.strip() if data.description else None,
        rest_duration_seconds=data.rest_duration_seconds,
        is_editable_by_student=(trainer_id is None),
        status=status_val,
        started_at=started_at,
        finished_at=finished_at,
    )
    db.add(session)
    await db.flush()

    for idx, ex_item in enumerate(data.exercises):
        if ex_item.exercise_id is not None:
            ex = await ensure_exercise_accessible(db, ex_item.exercise_id, current_user)
            exercise_id = ex.id
        elif ex_item.new_exercise is not None:
            ne = ex_item.new_exercise
            normalized_muscles = await validate_and_normalize_exercise_muscles(
                db, ne.muscles, ne.muscle_group_ids
            )
            new_ex = Exercise(
                owner_id=current_user.id,
                name=ne.name.strip(),
                description=ne.description.strip() if ne.description else None,
                details=ne.details.strip() if ne.details else None,
                tracking_type=ne.tracking_type,
                is_system=False,
            )
            db.add(new_ex)
            await db.flush()

            for mg_id, role, weight in normalized_muscles:
                db.add(
                    ExerciseMuscle(
                        exercise_id=new_ex.id,
                        muscle_group_id=mg_id,
                        role=role,
                        activation_weight=weight,
                    )
                )
            await apply_tags_to_exercise(
                db,
                new_ex.id,
                ne.tag_names,
                current_user.id,
                is_system_exercise=False,
            )
            exercise_id = new_ex.id
        else:
            raise HTTPException(
                status_code=400,
                detail="Кожна вправа повинна містити exercise_id або new_exercise",
            )

        se = SessionExercise(
            session_id=session.id,
            exercise_id=exercise_id,
            position=idx + 1,
            note=ex_item.note.strip() if ex_item.note else None,
        )
        db.add(se)
        await db.flush()

        for s_idx, st in enumerate(ex_item.sets):
            is_done = status_val == "DONE"
            db.add(
                SessionExerciseSet(
                    session_exercise_id=se.id,
                    position=s_idx + 1,
                    planned_reps=st.planned_reps,
                    planned_reps_max=st.planned_reps_max,
                    planned_weight=st.planned_weight,
                    planned_duration_sec=st.planned_duration_sec,
                    planned_rpe=st.planned_rpe,
                    actual_reps=st.planned_reps if is_done else None,
                    actual_weight=st.planned_weight if is_done else None,
                    actual_duration_sec=st.planned_duration_sec if is_done else None,
                    actual_rpe=st.planned_rpe if is_done else None,
                    completed=is_done,
                    is_warmup=st.is_warmup,
                    is_extra=False,
                )
            )

    await db.commit()

    if data.notify_student and student_user and student_user.tg_id:
        trainer_name = current_user.full_name or current_user.username or "Тренер"
        background_tasks.add_task(
            notify_session_assigned,
            student_user.tg_id,
            trainer_name,
            session.title,
            session.planned_date,
        )

    result = await db.execute(
        select(TrainingSession)
        .where(TrainingSession.id == session.id)
        .options(*session_detail_options())
    )
    loaded = result.scalars().unique().one()
    return await serialize_session_detail(db, loaded, current_user)


@router.get("/active", response_model=Optional[TrainingSessionResponse])
async def get_active_session(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(TrainingSession)
        .where(
            TrainingSession.owner_id == current_user.id,
            TrainingSession.status == "IN_PROGRESS",
        )
        .options(*session_list_summary_options())
        .order_by(desc(TrainingSession.started_at), desc(TrainingSession.id))
        .limit(1)
    )
    sess = result.scalars().unique().one_or_none()
    if not sess:
        return None
    return (await serialize_session_summary_list(db, [sess]))[0]


@router.get("/{session_id}", response_model=TrainingSessionDetailResponse)
async def get_session(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user, detail=True)
    return await serialize_session_detail(db, session, current_user)


@router.patch("/{session_id}", response_model=TrainingSessionResponse)
async def update_session(
    session_id: int,
    data: TrainingSessionUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    check_plan_edit_permission(session, current_user)

    effective_today = data.client_today or date_type.today()

    if data.title is not None:
        session.title = data.title
    if data.planned_date is not None:
        if session.status == "DONE" and data.planned_date > effective_today:
            raise HTTPException(
                status_code=400,
                detail="Завершене тренування не можна переносити на майбутню дату — скористайтесь копіюванням",
            )
        session.planned_date = data.planned_date
    if data.description is not None:
        session.description = data.description
    if data.rest_duration_seconds is not None:
        session.rest_duration_seconds = data.rest_duration_seconds
    if data.is_editable_by_student is not None and session.owner_id != current_user.id:
        session.is_editable_by_student = data.is_editable_by_student
    if "duration_minutes" in data.model_fields_set:
        apply_session_duration(session, data.duration_minutes, effective_today)

    await db.commit()
    await db.refresh(session)
    await session_broadcaster.publish(session.id, "session_updated", current_user.id)
    return session


@router.delete("/{session_id}", status_code=204)
async def delete_session(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    check_plan_edit_permission(session, current_user)
    await db.delete(session)
    await db.commit()
    await session_broadcaster.publish(session_id, "session_deleted", current_user.id)


@router.patch("/{session_id}/start", response_model=TrainingSessionResponse)
async def start_session(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    session.status = "IN_PROGRESS"
    if not session.started_at:
        session.started_at = datetime.utcnow()
    await db.commit()
    await db.refresh(session)
    await session_broadcaster.publish(session.id, "session_started", current_user.id)
    return session


@router.patch("/{session_id}/finish", response_model=TrainingSessionResponse)
async def finish_session(
    session_id: int,
    background_tasks: BackgroundTasks,
    data: Optional[SessionFinishRequest] = Body(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    session.status = "DONE"
    if data is not None and "duration_minutes" in data.model_fields_set and data.duration_minutes is not None:
        session.finished_at = session.finished_at or datetime.utcnow()
        apply_session_duration(session, data.duration_minutes, date_type.today())
    else:
        session.finished_at = datetime.utcnow()

    if data is not None:
        if data.feedback_rating is not None:
            session.student_feedback_rating = data.feedback_rating
        if data.feedback_comment is not None:
            cleaned = data.feedback_comment.strip()
            session.student_feedback_comment = cleaned or None

    if session.trainer_id and current_user.id == session.owner_id:
        session.reviewed_at = None
    else:
        session.reviewed_at = datetime.utcnow()

    await db.commit()
    await db.refresh(session)
    await session_broadcaster.publish(session.id, "session_finished", current_user.id)

    if session.trainer_id and current_user.id == session.owner_id:
        tr_res = await db.execute(select(User).where(User.id == session.trainer_id))
        trainer = tr_res.scalar_one_or_none()
        if trainer and trainer.tg_id:
            student_name = current_user.full_name or current_user.username or "Учень"
            background_tasks.add_task(
                notify_session_finished,
                trainer.tg_id,
                student_name,
                session.title,
            )

    return session


@router.post("/{session_id}/review", response_model=TrainingSessionResponse)
async def review_session(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    if session.owner_id == current_user.id:
        raise HTTPException(status_code=403, detail="Позначити перевіреним може лише тренер")
    session.reviewed_at = datetime.utcnow()
    await db.commit()
    await db.refresh(session)
    await session_broadcaster.publish(session.id, "session_updated", current_user.id)
    return session


@router.post("/{session_id}/duplicate", response_model=TrainingSessionDetailResponse, status_code=201)
async def duplicate_session(
    session_id: int,
    data: SessionDuplicateRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Копіює сесію на іншу дату (за плановими або фактичними значеннями)."""
    source = await get_session_with_access(db, session_id, current_user, detail=True)
    effective_today = data.client_today or date_type.today()
    is_past = data.planned_date < effective_today
    now = datetime.utcnow()

    is_trainer_action = source.owner_id != current_user.id
    new_session = TrainingSession(
        owner_id=source.owner_id,
        trainer_id=current_user.id if is_trainer_action else None,
        source_workout_day_id=source.source_workout_day_id,
        title=source.title,
        description=source.description,
        planned_date=data.planned_date,
        rest_duration_seconds=source.rest_duration_seconds,
        is_editable_by_student=not is_trainer_action,
        status="DONE" if is_past else "PLANNED",
        started_at=None,
        finished_at=None,
        reviewed_at=now if is_past else None,
    )
    db.add(new_session)
    await db.flush()

    for se in sorted(source.exercises, key=lambda x: x.position):
        new_se = SessionExercise(
            session_id=new_session.id,
            exercise_id=se.exercise_id,
            position=se.position,
            note=se.note,
        )
        db.add(new_se)
        await db.flush()

        sorted_sets = sorted(se.sets, key=lambda x: x.position)
        if data.source_mode == "actual":
            sets_to_copy = [s for s in sorted_sets if s.completed]
            if not sets_to_copy:
                sets_to_copy = [s for s in sorted_sets if not s.is_extra]
            for pos, s in enumerate(sets_to_copy, start=1):
                has_actual_reps = s.actual_reps is not None
                p_reps = s.actual_reps if has_actual_reps else s.planned_reps
                p_reps_max = None if has_actual_reps else s.planned_reps_max
                p_weight = s.actual_weight if s.actual_weight is not None else s.planned_weight
                p_dur = s.actual_duration_sec if s.actual_duration_sec is not None else s.planned_duration_sec
                p_rpe = s.actual_rpe if s.actual_rpe is not None else s.planned_rpe
                db.add(
                    SessionExerciseSet(
                        session_exercise_id=new_se.id,
                        position=pos,
                        planned_reps=p_reps,
                        planned_reps_max=p_reps_max,
                        planned_weight=p_weight,
                        planned_duration_sec=p_dur,
                        planned_rpe=p_rpe,
                        is_warmup=s.is_warmup,
                        is_extra=False,
                        completed=is_past,
                    )
                )
        else:
            sets_to_copy = [s for s in sorted_sets if not s.is_extra]
            for pos, s in enumerate(sets_to_copy, start=1):
                db.add(
                    SessionExerciseSet(
                        session_exercise_id=new_se.id,
                        position=pos,
                        planned_reps=s.planned_reps,
                        planned_reps_max=s.planned_reps_max,
                        planned_weight=s.planned_weight,
                        planned_duration_sec=s.planned_duration_sec,
                        planned_rpe=s.planned_rpe,
                        is_warmup=s.is_warmup,
                        is_extra=False,
                        completed=is_past,
                    )
                )

    await db.commit()

    if data.notify_student and is_trainer_action:
        stu_res = await db.execute(select(User).where(User.id == source.owner_id))
        student_user = stu_res.scalar_one_or_none()
        if student_user and student_user.tg_id:
            trainer_name = current_user.full_name or current_user.username or "Тренер"
            background_tasks.add_task(
                notify_session_assigned,
                student_user.tg_id,
                trainer_name,
                new_session.title,
                new_session.planned_date,
            )

    refreshed = await db.execute(
        select(TrainingSession)
        .where(TrainingSession.id == new_session.id)
        .options(*session_detail_options())
    )
    loaded = refreshed.scalars().unique().one()
    return await serialize_session_detail(db, loaded, current_user)


@router.patch("/{session_id}/resume", response_model=TrainingSessionResponse)
async def resume_session(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    session.status = "IN_PROGRESS"
    session.finished_at = None
    await db.commit()
    await db.refresh(session)
    await session_broadcaster.publish(session.id, "session_resumed", current_user.id)
    return session


@router.post("/{session_id}/save-as-template", response_model=WorkoutDayResponse, status_code=201)
async def save_as_template(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user, detail=True)
    return await save_session_as_template(db, session, current_user)


@router.post("/{session_id}/copy-from/{source_day_id}", response_model=TrainingSessionDetailResponse)
async def copy_session_from_workout_day(
    session_id: int,
    source_day_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Копіює вправи й підходи із шаблону source_day_id у сесію session_id.
    Якщо сесія порожня — підтягує також назву й опис; якщо вправи вже є — додає в кінець без зміни назви/опису.
    """
    session = await get_session_with_access(db, session_id, current_user, detail=True)
    check_plan_edit_permission(session, current_user)

    src_res = await db.execute(
        select(WorkoutDay)
        .where(WorkoutDay.id == source_day_id, WorkoutDay.owner_id == current_user.id)
        .options(selectinload(WorkoutDay.exercises).selectinload(WorkoutExercise.sets))
    )
    source_day = src_res.scalars().unique().one_or_none()
    if not source_day:
        raise HTTPException(status_code=404, detail="Шаблон не знайдено")

    if len(session.exercises) == 0:
        session.title = source_day.title
        session.description = source_day.description
        session.source_workout_day_id = source_day.id
        base_pos = 0
    else:
        base_pos = max((e.position for e in session.exercises), default=0)

    for idx, src_ex in enumerate(sorted(source_day.exercises, key=lambda x: x.position)):
        se = SessionExercise(
            session_id=session.id,
            exercise_id=src_ex.exercise_id,
            position=base_pos + idx + 1,
            note=src_ex.note,
        )
        db.add(se)
        await db.flush()

        for src_set in sorted(src_ex.sets, key=lambda x: x.position):
            db.add(
                SessionExerciseSet(
                    session_exercise_id=se.id,
                    position=src_set.position,
                    planned_reps=src_set.target_reps,
                    planned_reps_max=src_set.target_reps_max,
                    planned_weight=src_set.target_weight,
                    planned_duration_sec=src_set.target_duration_sec,
                    planned_rpe=src_set.target_rpe,
                    is_warmup=src_set.is_warmup,
                    completed=False,
                )
            )

    await db.commit()
    await session_broadcaster.publish(session_id, "session_updated", current_user.id)

    result = await db.execute(
        select(TrainingSession)
        .where(TrainingSession.id == session_id)
        .options(*session_detail_options())
        .execution_options(populate_existing=True)
    )
    loaded = result.scalars().unique().one()
    return await serialize_session_detail(db, loaded, current_user)


@router.post("/{session_id}/notify-student")
async def notify_student_about_session(
    session_id: int,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Надсилає учню Telegram-сповіщення про призначене тренування (викликається тренером явно)."""
    session = await get_session_with_access(db, session_id, current_user)
    if session.owner_id == current_user.id:
        raise HTTPException(
            status_code=403,
            detail="Лише тренер може надсилати сповіщення учню",
        )

    st_res = await db.execute(select(User).where(User.id == session.owner_id))
    student = st_res.scalar_one_or_none()
    if student and student.tg_id:
        trainer_name = current_user.full_name or current_user.username or "Тренер"
        background_tasks.add_task(
            notify_session_assigned,
            student.tg_id,
            trainer_name,
            session.title,
            session.planned_date,
        )

    return {"status": "sent"}


@router.post("/{session_id}/exercises", response_model=TrainingSessionDetailResponse, status_code=201)
async def add_exercise_to_session(
    session_id: int,
    data: SessionExerciseAddRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    check_plan_edit_permission(session, current_user)
    await ensure_exercise_accessible(
        db,
        data.exercise_id,
        current_user,
        extra_allowed_owner_id=session.owner_id,
    )

    pos_result = await db.execute(
        select(SessionExercise).where(SessionExercise.session_id == session_id)
    )
    existing = pos_result.scalars().all()
    position = max((e.position for e in existing), default=0) + 1

    se = SessionExercise(
        session_id=session_id,
        exercise_id=data.exercise_id,
        position=position,
        note=data.note,
    )
    db.add(se)
    await db.flush()
    if data.with_initial_set:
        db.add(
            SessionExerciseSet(
                session_exercise_id=se.id,
                position=1,
                is_warmup=False,
                completed=(session.status == "DONE"),
            )
        )
    await db.commit()
    await session_broadcaster.publish(session_id, "exercise_added", current_user.id)

    result = await db.execute(
        select(TrainingSession)
        .where(TrainingSession.id == session_id)
        .options(*session_detail_options())
    )
    loaded = result.scalars().unique().one()
    return await serialize_session_detail(db, loaded, current_user)


@router.delete("/{session_id}/exercises/{se_id}", status_code=204)
async def remove_exercise_from_session(
    session_id: int,
    se_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    check_plan_edit_permission(session, current_user)

    result = await db.execute(
        select(SessionExercise).where(
            SessionExercise.id == se_id,
            SessionExercise.session_id == session_id,
        )
    )
    se = result.scalar_one_or_none()
    if not se:
        raise HTTPException(status_code=404, detail="Вправу не знайдено")

    await db.delete(se)
    await db.commit()
    await session_broadcaster.publish(session_id, "exercise_removed", current_user.id)


@router.patch("/{session_id}/exercises/{se_id}", response_model=SessionExerciseResponse)
async def update_session_exercise(
    session_id: int,
    se_id: int,
    data: SessionExerciseUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    check_plan_edit_permission(session, current_user)

    result = await db.execute(
        select(SessionExercise).where(
            SessionExercise.id == se_id,
            SessionExercise.session_id == session_id,
        )
    )
    se = result.scalar_one_or_none()
    if not se:
        raise HTTPException(status_code=404, detail="Вправу не знайдено")
    swapped = False
    if data.exercise_id is not None and data.exercise_id != se.exercise_id:
        await ensure_exercise_accessible(
            db,
            data.exercise_id,
            current_user,
            extra_allowed_owner_id=session.owner_id,
        )
        se.exercise_id = data.exercise_id
        swapped = True

    if data.note is not None:
        se.note = data.note

    await db.commit()
    await session_broadcaster.publish(
        session_id,
        "exercise_swapped" if swapped else "exercise_note_updated",
        current_user.id,
    )

    result2 = await db.execute(
        select(SessionExercise)
        .where(SessionExercise.id == se_id)
        .options(
            selectinload(SessionExercise.exercise).selectinload(Exercise.media),
            selectinload(SessionExercise.exercise).selectinload(Exercise.muscles).selectinload(ExerciseMuscle.muscle_group),
            selectinload(SessionExercise.exercise).selectinload(Exercise.exercise_tags).selectinload(ExerciseTag.tag),
            selectinload(SessionExercise.sets),
        )
        .execution_options(populate_existing=True)
    )
    loaded_se = result2.scalars().unique().one()
    notes_map = await get_personal_notes_map(db, current_user.id, [loaded_se.exercise_id])
    saved_ids = await get_saved_source_ids(db, current_user.id)
    last_sets_map = await get_last_sets_map(
        db, session.owner_id, [loaded_se.exercise_id], session.id, session.planned_date
    )
    return {
        "id": loaded_se.id,
        "session_id": loaded_se.session_id,
        "exercise_id": loaded_se.exercise_id,
        "position": loaded_se.position,
        "note": loaded_se.note,
        "sets": sorted(loaded_se.sets, key=lambda s: s.position),
        "exercise": build_exercise_dict(loaded_se.exercise, notes_map, saved_ids) if loaded_se.exercise else None,
        "last_sets": last_sets_map.get(loaded_se.exercise_id, []),
    }


@router.patch(
    "/{session_id}/exercises/{se_id}/sets/{set_id}",
    response_model=SessionExerciseSetResponse,
)
async def update_session_set(
    session_id: int,
    se_id: int,
    set_id: int,
    data: SessionExerciseSetUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    await _get_session_exercise_or_404(db, session_id, se_id)

    result = await db.execute(
        select(SessionExerciseSet).where(
            SessionExerciseSet.id == set_id,
            SessionExerciseSet.session_exercise_id == se_id,
        )
    )
    set_obj = result.scalar_one_or_none()
    if not set_obj:
        raise HTTPException(status_code=404, detail="Підхід не знайдено")

    is_student = session.owner_id == current_user.id
    can_edit_plan = (session.trainer_id is None) or (not is_student)

    fields = data.model_fields_set
    if can_edit_plan:
        if "planned_reps" in fields:
            set_obj.planned_reps = data.planned_reps
        if "planned_reps_max" in fields:
            set_obj.planned_reps_max = data.planned_reps_max
        if "planned_weight" in fields:
            set_obj.planned_weight = data.planned_weight
        if "planned_duration_sec" in fields:
            set_obj.planned_duration_sec = data.planned_duration_sec
        if "planned_rpe" in fields:
            set_obj.planned_rpe = data.planned_rpe
        if data.is_warmup is not None:
            set_obj.is_warmup = data.is_warmup
    elif set_obj.is_extra and data.is_warmup is not None:
        set_obj.is_warmup = data.is_warmup

    if "actual_reps" in fields:
        set_obj.actual_reps = data.actual_reps
    if "actual_weight" in fields:
        set_obj.actual_weight = data.actual_weight
    if "actual_duration_sec" in fields:
        set_obj.actual_duration_sec = data.actual_duration_sec
    if "actual_rpe" in fields:
        set_obj.actual_rpe = data.actual_rpe
    if data.completed is not None:
        set_obj.completed = data.completed

    await db.commit()
    await db.refresh(set_obj)
    await session_broadcaster.publish(session_id, "set_updated", current_user.id)
    return set_obj


@router.post(
    "/{session_id}/exercises/{se_id}/sets",
    response_model=SessionExerciseSetResponse,
    status_code=201,
)
async def add_set_to_session_exercise(
    session_id: int,
    se_id: int,
    data: SessionExerciseSetCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    await _get_session_exercise_or_404(db, session_id, se_id)

    is_student_on_trainer_session = (
        session.trainer_id is not None and session.owner_id == current_user.id
    )
    if is_student_on_trainer_session and session.status == "PLANNED":
        raise HTTPException(
            status_code=403,
            detail="Додаткові підходи можна додавати під час або після початку тренування",
        )

    pos_result = await db.execute(
        select(SessionExerciseSet).where(SessionExerciseSet.session_exercise_id == se_id)
    )
    existing = pos_result.scalars().all()
    position = max((s.position for s in existing), default=0) + 1

    if is_student_on_trainer_session:
        new_set = SessionExerciseSet(
            session_exercise_id=se_id,
            position=position,
            planned_reps=None,
            planned_reps_max=None,
            planned_weight=None,
            planned_duration_sec=None,
            planned_rpe=None,
            actual_reps=data.actual_reps,
            actual_weight=data.actual_weight,
            actual_duration_sec=data.actual_duration_sec,
            actual_rpe=data.actual_rpe,
            is_warmup=data.is_warmup,
            is_extra=True,
            completed=bool(data.completed) if data.completed is not None else False,
        )
    else:
        new_set = SessionExerciseSet(
            session_exercise_id=se_id,
            position=position,
            planned_reps=data.planned_reps,
            planned_reps_max=data.planned_reps_max,
            planned_weight=data.planned_weight,
            planned_duration_sec=data.planned_duration_sec,
            planned_rpe=data.planned_rpe,
            actual_reps=data.actual_reps,
            actual_weight=data.actual_weight,
            actual_duration_sec=data.actual_duration_sec,
            actual_rpe=data.actual_rpe,
            is_warmup=data.is_warmup,
            is_extra=False,
            completed=bool(data.completed) if data.completed is not None else False,
        )
    db.add(new_set)
    await db.commit()
    await db.refresh(new_set)
    await session_broadcaster.publish(session_id, "set_added", current_user.id)
    return new_set


@router.post("/{session_id}/complete-all-sets", response_model=TrainingSessionDetailResponse)
async def complete_all_session_sets(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Позначає всі невиконані підходи як виконані (дозволено учню навіть при заблокованому плані)."""
    session = await get_session_with_access(db, session_id, current_user, detail=True)

    for ex in session.exercises:
        for s in ex.sets:
            if not s.completed:
                s.actual_reps = s.actual_reps if s.actual_reps is not None else s.planned_reps
                s.actual_weight = s.actual_weight if s.actual_weight is not None else s.planned_weight
                s.actual_duration_sec = (
                    s.actual_duration_sec if s.actual_duration_sec is not None else s.planned_duration_sec
                )
                s.actual_rpe = s.actual_rpe if s.actual_rpe is not None else s.planned_rpe
                s.completed = True

    await db.commit()
    await session_broadcaster.publish(session_id, "sets_completed", current_user.id)

    result = await db.execute(
        select(TrainingSession)
        .where(TrainingSession.id == session_id)
        .options(*session_detail_options())
    )
    loaded = result.scalars().unique().one()
    return await serialize_session_detail(db, loaded, current_user)


@router.delete("/{session_id}/exercises/{se_id}/sets/{set_id}", status_code=204)
async def delete_session_set(
    session_id: int,
    se_id: int,
    set_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    await _get_session_exercise_or_404(db, session_id, se_id)

    result = await db.execute(
        select(SessionExerciseSet).where(
            SessionExerciseSet.id == set_id,
            SessionExerciseSet.session_exercise_id == se_id,
        )
    )
    set_obj = result.scalar_one_or_none()
    if not set_obj:
        raise HTTPException(status_code=404, detail="Підхід не знайдено")

    if session.trainer_id is not None and session.owner_id == current_user.id:
        if not set_obj.is_extra:
            raise HTTPException(
                status_code=403,
                detail="Заплановані тренером підходи не можна видаляти — просто залиште їх невиконаними",
            )

    await db.delete(set_obj)
    await db.commit()
    await session_broadcaster.publish(session_id, "set_deleted", current_user.id)


@router.put("/{session_id}/exercises/reorder", status_code=204)
async def reorder_session_exercises(
    session_id: int,
    order: List[SessionExerciseReorderItem],
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = await get_session_with_access(db, session_id, current_user)
    check_plan_edit_permission(session, current_user)
    for item in order:
        await db.execute(
            sql_update(SessionExercise)
            .where(
                SessionExercise.id == item.se_id,
                SessionExercise.session_id == session_id,
            )
            .values(position=item.position)
        )
    await db.commit()
    await session_broadcaster.publish(session_id, "exercises_reordered", current_user.id)
