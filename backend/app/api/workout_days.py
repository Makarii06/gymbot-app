from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from app.auth import get_current_user
from app.database import get_db
from app.models import (
    Exercise,
    ExerciseMuscle,
    ExerciseTag,
    User,
    WorkoutDay,
    WorkoutExercise,
    WorkoutSetTemplate,
)
from app.schemas import (
    ExerciseReorderItem,
    WorkoutDayCreate,
    WorkoutDayDetailResponse,
    WorkoutDayFromDraftCreate,
    WorkoutDayResponse,
    WorkoutDayUpdate,
    WorkoutExerciseAddRequest,
    WorkoutExerciseNoteUpdate,
    WorkoutExerciseResponse,
    WorkoutSetTemplateCreate,
    WorkoutSetTemplateResponse,
    WorkoutSetTemplateUpdate,
)
from app.services.exercises import (
    build_exercise_dict,
    ensure_exercise_accessible,
    get_personal_notes_map,
    get_saved_source_ids,
)

router = APIRouter(prefix="/api/workout-days", tags=["Workout Days"])


def _workout_day_detail_query():
    return select(WorkoutDay).options(
        selectinload(WorkoutDay.exercises).selectinload(WorkoutExercise.sets),
        selectinload(WorkoutDay.exercises)
        .selectinload(WorkoutExercise.exercise)
        .selectinload(Exercise.exercise_tags)
        .selectinload(ExerciseTag.tag),
        selectinload(WorkoutDay.exercises)
        .selectinload(WorkoutExercise.exercise)
        .selectinload(Exercise.muscles)
        .selectinload(ExerciseMuscle.muscle_group),
        selectinload(WorkoutDay.exercises)
        .selectinload(WorkoutExercise.exercise)
        .selectinload(Exercise.media),
    )


async def _serialize_workout_exercise(
    db: AsyncSession,
    we: WorkoutExercise,
    user_id: int,
    notes_map: dict[int, str] | None = None,
    saved_ids: set[int] | None = None,
) -> dict:
    if notes_map is None:
        notes_map = await get_personal_notes_map(db, user_id, [we.exercise_id])
    if saved_ids is None:
        saved_ids = await get_saved_source_ids(db, user_id)
    return {
        "id": we.id,
        "workout_day_id": we.workout_day_id,
        "exercise_id": we.exercise_id,
        "position": we.position,
        "note": we.note,
        "sets": sorted(we.sets, key=lambda s: s.position),
        "exercise": build_exercise_dict(we.exercise, notes_map, saved_ids) if we.exercise else None,
    }


async def serialize_workout_day_detail(db: AsyncSession, day: WorkoutDay, user_id: int) -> dict:
    ex_ids = [we.exercise_id for we in day.exercises]
    notes_map = await get_personal_notes_map(db, user_id, ex_ids)
    saved_ids = await get_saved_source_ids(db, user_id)

    exercises_data = [
        await _serialize_workout_exercise(db, we, user_id, notes_map, saved_ids)
        for we in sorted(day.exercises, key=lambda x: x.position)
    ]

    return {
        "id": day.id,
        "owner_id": day.owner_id,
        "program_id": day.program_id,
        "position": day.position,
        "source_workout_day_id": day.source_workout_day_id,
        "title": day.title,
        "description": day.description,
        "created_at": day.created_at,
        "exercises": exercises_data,
    }


@router.get("/", response_model=List[WorkoutDayDetailResponse])
async def read_days(
    include_programs: bool = False,
    skip: int = 0,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Повертає шаблони тренувань користувача (за замовчуванням лише самостійні: program_id IS NULL)."""
    query = _workout_day_detail_query().where(WorkoutDay.owner_id == current_user.id)
    if not include_programs:
        query = query.where(WorkoutDay.program_id.is_(None))

    result = await db.execute(query.order_by(WorkoutDay.created_at.desc()).offset(skip).limit(limit))
    days = result.scalars().unique().all()
    return [await serialize_workout_day_detail(db, day, current_user.id) for day in days]


@router.post("/", response_model=WorkoutDayResponse, status_code=status.HTTP_201_CREATED)
async def create_day(
    day_in: WorkoutDayCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    db_day = WorkoutDay(
        owner_id=current_user.id,
        program_id=None,
        position=None,
        title=day_in.title,
        description=day_in.description,
    )
    db.add(db_day)
    await db.commit()
    await db.refresh(db_day)
    return db_day


@router.post("/from-draft", response_model=WorkoutDayDetailResponse, status_code=status.HTTP_201_CREATED)
async def save_workout_day_from_draft(
    data: WorkoutDayFromDraftCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if data.workout_day_id is not None:
        res = await db.execute(
            select(WorkoutDay)
            .where(WorkoutDay.id == data.workout_day_id)
            .options(selectinload(WorkoutDay.exercises).selectinload(WorkoutExercise.sets))
        )
        db_day = res.scalars().unique().one_or_none()
        if not db_day:
            raise HTTPException(status_code=404, detail="Шаблон тренування не знайдено")
        if db_day.owner_id != current_user.id:
            raise HTTPException(status_code=403, detail="Немає прав для редагування цього шаблону")
        db_day.title = data.title.strip()
        db_day.description = data.description.strip() if data.description else None
        for old_ex in list(db_day.exercises):
            await db.delete(old_ex)
        await db.flush()
    else:
        db_day = WorkoutDay(
            owner_id=current_user.id,
            program_id=None,
            position=None,
            title=data.title.strip(),
            description=data.description.strip() if data.description else None,
        )
        db.add(db_day)
        await db.flush()

    for idx, ex_item in enumerate(data.exercises):
        ex = await ensure_exercise_accessible(db, ex_item.exercise_id, current_user)
        we = WorkoutExercise(
            workout_day_id=db_day.id,
            exercise_id=ex.id,
            position=idx + 1,
            note=ex_item.note.strip() if ex_item.note else None,
        )
        db.add(we)
        await db.flush()
        for s_idx, st in enumerate(ex_item.sets):
            db.add(
                WorkoutSetTemplate(
                    workout_exercise_id=we.id,
                    position=s_idx + 1,
                    target_reps=st.planned_reps,
                    target_reps_max=st.planned_reps_max,
                    target_weight=st.planned_weight,
                    target_duration_sec=st.planned_duration_sec,
                    target_rpe=st.planned_rpe,
                    is_warmup=st.is_warmup,
                )
            )

    await db.commit()
    result = await db.execute(_workout_day_detail_query().where(WorkoutDay.id == db_day.id))
    loaded = result.scalars().unique().one()
    return await serialize_workout_day_detail(db, loaded, current_user.id)


@router.get("/{day_id}", response_model=WorkoutDayDetailResponse)
async def read_day(
    day_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(_workout_day_detail_query().where(WorkoutDay.id == day_id))
    day = result.scalars().unique().one_or_none()
    if not day:
        raise HTTPException(status_code=404, detail="Тренування не знайдено")
    if day.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає доступу")
    return await serialize_workout_day_detail(db, day, current_user.id)


@router.put("/{day_id}", response_model=WorkoutDayResponse)
async def update_day(
    day_id: int,
    day_in: WorkoutDayUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(WorkoutDay).where(WorkoutDay.id == day_id))
    day = result.scalar_one_or_none()
    if not day:
        raise HTTPException(status_code=404, detail="Тренування не знайдено")
    if day.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав для редагування")

    update_data = day_in.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(day, field, value)

    await db.commit()
    await db.refresh(day)
    return day


@router.delete("/{day_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_day(
    day_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(WorkoutDay).where(WorkoutDay.id == day_id))
    day = result.scalar_one_or_none()
    if not day:
        raise HTTPException(status_code=404, detail="Тренування не знайдено")
    if day.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав для видалення")

    await db.delete(day)
    await db.commit()
    return None


@router.post("/{day_id}/copy-from/{source_day_id}", response_model=WorkoutDayDetailResponse)
async def copy_from_workout_day(
    day_id: int,
    source_day_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Копіює вправи й підходи із шаблону source_day_id у day_id (незалежна копія).
    Якщо day_id порожній — підтягує також назву й опис; якщо вправи вже є — додає в кінець без зміни назви/опису.
    """
    day_res = await db.execute(
        select(WorkoutDay)
        .where(WorkoutDay.id == day_id)
        .options(selectinload(WorkoutDay.exercises))
    )
    day = day_res.scalars().unique().one_or_none()
    if not day:
        raise HTTPException(status_code=404, detail="Тренування не знайдено")
    if day.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    src_res = await db.execute(
        select(WorkoutDay)
        .where(WorkoutDay.id == source_day_id, WorkoutDay.owner_id == current_user.id)
        .options(selectinload(WorkoutDay.exercises).selectinload(WorkoutExercise.sets))
    )
    source_day = src_res.scalars().unique().one_or_none()
    if not source_day:
        raise HTTPException(status_code=404, detail="Шаблон не знайдено")

    if len(day.exercises) == 0:
        day.title = source_day.title
        day.description = source_day.description
        day.source_workout_day_id = source_day.id
        base_pos = 0
    else:
        base_pos = max((e.position for e in day.exercises), default=0)

    for idx, src_ex in enumerate(sorted(source_day.exercises, key=lambda x: x.position)):
        cloned_ex = WorkoutExercise(
            workout_day_id=day.id,
            exercise_id=src_ex.exercise_id,
            position=base_pos + idx + 1,
            note=src_ex.note,
        )
        db.add(cloned_ex)
        await db.flush()

        for src_set in sorted(src_ex.sets, key=lambda x: x.position):
            db.add(
                WorkoutSetTemplate(
                    workout_exercise_id=cloned_ex.id,
                    position=src_set.position,
                    target_reps=src_set.target_reps,
                    target_reps_max=src_set.target_reps_max,
                    target_weight=src_set.target_weight,
                    target_duration_sec=src_set.target_duration_sec,
                    target_rpe=src_set.target_rpe,
                    is_warmup=src_set.is_warmup,
                )
            )

    await db.commit()
    refreshed = await db.execute(
        _workout_day_detail_query()
        .where(WorkoutDay.id == day_id)
        .execution_options(populate_existing=True)
    )
    loaded = refreshed.scalars().unique().one()
    return await serialize_workout_day_detail(db, loaded, current_user.id)


@router.post("/{day_id}/exercises", response_model=WorkoutExerciseResponse, status_code=status.HTTP_201_CREATED)
async def add_exercise_to_day(
    day_id: int,
    body: WorkoutExerciseAddRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(WorkoutDay).where(WorkoutDay.id == day_id))
    day = result.scalar_one_or_none()
    if not day:
        raise HTTPException(status_code=404, detail="Тренування не знайдено")
    if day.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    await ensure_exercise_accessible(db, body.exercise_id, current_user)

    existing = await db.execute(
        select(WorkoutExercise).where(WorkoutExercise.workout_day_id == day_id)
    )
    items = existing.scalars().all()
    next_pos = max((e.position for e in items), default=0) + 1

    db_we = WorkoutExercise(
        workout_day_id=day_id,
        exercise_id=body.exercise_id,
        position=next_pos,
        note=body.note,
    )
    db.add(db_we)
    await db.flush()
    if body.with_initial_set:
        db.add(
            WorkoutSetTemplate(
                workout_exercise_id=db_we.id,
                position=1,
                is_warmup=False,
            )
        )
    await db.commit()

    we_res = await db.execute(
        select(WorkoutExercise)
        .where(WorkoutExercise.id == db_we.id)
        .options(
            selectinload(WorkoutExercise.sets),
            selectinload(WorkoutExercise.exercise).selectinload(Exercise.exercise_tags).selectinload(ExerciseTag.tag),
            selectinload(WorkoutExercise.exercise).selectinload(Exercise.muscles).selectinload(ExerciseMuscle.muscle_group),
            selectinload(WorkoutExercise.exercise).selectinload(Exercise.media),
        )
    )
    we = we_res.scalars().unique().one()
    return await _serialize_workout_exercise(db, we, current_user.id)


@router.delete("/{day_id}/exercises/{we_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_exercise_from_day(
    day_id: int,
    we_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    day_result = await db.execute(select(WorkoutDay).where(WorkoutDay.id == day_id))
    day = day_result.scalar_one_or_none()
    if not day or day.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    result = await db.execute(
        select(WorkoutExercise).where(
            WorkoutExercise.id == we_id,
            WorkoutExercise.workout_day_id == day_id,
        )
    )
    we = result.scalar_one_or_none()
    if not we:
        raise HTTPException(status_code=404, detail="Вправу в тренуванні не знайдено")

    await db.delete(we)
    await db.commit()
    return None


@router.put("/{day_id}/exercises/reorder", status_code=status.HTTP_204_NO_CONTENT)
async def reorder_exercises_in_day(
    day_id: int,
    order: List[ExerciseReorderItem],
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    day_result = await db.execute(select(WorkoutDay).where(WorkoutDay.id == day_id))
    day = day_result.scalar_one_or_none()
    if not day or day.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    for item in order:
        we_result = await db.execute(
            select(WorkoutExercise).where(
                WorkoutExercise.id == item.we_id,
                WorkoutExercise.workout_day_id == day_id,
            )
        )
        we = we_result.scalar_one_or_none()
        if we:
            we.position = item.position

    await db.commit()
    return None


@router.patch("/{day_id}/exercises/{we_id}/note", response_model=WorkoutExerciseResponse)
async def update_exercise_note(
    day_id: int,
    we_id: int,
    body: WorkoutExerciseNoteUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    day_result = await db.execute(select(WorkoutDay).where(WorkoutDay.id == day_id))
    day = day_result.scalar_one_or_none()
    if not day or day.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    result = await db.execute(
        select(WorkoutExercise)
        .where(WorkoutExercise.id == we_id, WorkoutExercise.workout_day_id == day_id)
        .options(
            selectinload(WorkoutExercise.sets),
            selectinload(WorkoutExercise.exercise).selectinload(Exercise.exercise_tags).selectinload(ExerciseTag.tag),
            selectinload(WorkoutExercise.exercise).selectinload(Exercise.muscles).selectinload(ExerciseMuscle.muscle_group),
            selectinload(WorkoutExercise.exercise).selectinload(Exercise.media),
        )
    )
    we = result.scalars().unique().one_or_none()
    if not we:
        raise HTTPException(status_code=404, detail="Вправу не знайдено")

    we.note = body.note
    await db.commit()
    refreshed = await db.execute(
        select(WorkoutExercise)
        .where(WorkoutExercise.id == we_id)
        .options(
            selectinload(WorkoutExercise.sets),
            selectinload(WorkoutExercise.exercise).selectinload(Exercise.exercise_tags).selectinload(ExerciseTag.tag),
            selectinload(WorkoutExercise.exercise).selectinload(Exercise.muscles).selectinload(ExerciseMuscle.muscle_group),
            selectinload(WorkoutExercise.exercise).selectinload(Exercise.media),
        )
    )
    loaded_we = refreshed.scalars().unique().one()
    return await _serialize_workout_exercise(db, loaded_we, current_user.id)


@router.post("/exercises/{we_id}/sets", response_model=WorkoutSetTemplateResponse, status_code=status.HTTP_201_CREATED)
async def add_set_to_exercise(
    we_id: int,
    body: WorkoutSetTemplateCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(WorkoutExercise)
        .where(WorkoutExercise.id == we_id)
        .options(selectinload(WorkoutExercise.sets))
    )
    we = result.scalars().unique().one_or_none()
    if not we:
        raise HTTPException(status_code=404, detail="Вправу в тренуванні не знайдено")

    day_result = await db.execute(select(WorkoutDay).where(WorkoutDay.id == we.workout_day_id))
    day = day_result.scalar_one_or_none()
    if not day or day.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    position = max((s.position for s in we.sets), default=0) + 1
    db_set = WorkoutSetTemplate(
        workout_exercise_id=we_id,
        position=position,
        target_reps=body.target_reps,
        target_reps_max=body.target_reps_max,
        target_weight=body.target_weight,
        target_duration_sec=body.target_duration_sec,
        target_rpe=body.target_rpe,
        is_warmup=body.is_warmup,
    )
    db.add(db_set)
    await db.commit()
    await db.refresh(db_set)
    return db_set


@router.put("/sets/{set_id}", response_model=WorkoutSetTemplateResponse)
async def update_set(
    set_id: int,
    body: WorkoutSetTemplateUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(WorkoutSetTemplate).where(WorkoutSetTemplate.id == set_id))
    db_set = result.scalar_one_or_none()
    if not db_set:
        raise HTTPException(status_code=404, detail="Підхід не знайдено")

    we_result = await db.execute(select(WorkoutExercise).where(WorkoutExercise.id == db_set.workout_exercise_id))
    we = we_result.scalar_one_or_none()
    day_result = await db.execute(select(WorkoutDay).where(WorkoutDay.id == we.workout_day_id))
    day = day_result.scalar_one_or_none()
    if not day or day.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    update_data = body.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(db_set, field, value)

    await db.commit()
    await db.refresh(db_set)
    return db_set


@router.delete("/sets/{set_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_set(
    set_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(WorkoutSetTemplate).where(WorkoutSetTemplate.id == set_id))
    db_set = result.scalar_one_or_none()
    if not db_set:
        raise HTTPException(status_code=404, detail="Підхід не знайдено")

    we_result = await db.execute(select(WorkoutExercise).where(WorkoutExercise.id == db_set.workout_exercise_id))
    we = we_result.scalar_one_or_none()
    day_result = await db.execute(select(WorkoutDay).where(WorkoutDay.id == we.workout_day_id))
    day = day_result.scalar_one_or_none()
    if not day or day.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    await db.delete(db_set)
    await db.commit()
    return None
