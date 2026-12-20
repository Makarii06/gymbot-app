from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from app.api.workout_days import _workout_day_detail_query, serialize_workout_day_detail
from app.auth import get_current_user
from app.database import get_db
from app.models import (
    User,
    WorkoutDay,
    WorkoutExercise,
    WorkoutProgram,
    WorkoutSetTemplate,
)
from app.schemas import (
    ProgramDayCreate,
    WorkoutDayDetailResponse,
    WorkoutProgramCreate,
    WorkoutProgramResponse,
    WorkoutProgramUpdate,
)

router = APIRouter(prefix="/api/programs", tags=["Programs"])


@router.get("/", response_model=List[WorkoutProgramResponse])
async def read_programs(
    skip: int = 0,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(WorkoutProgram)
        .where(WorkoutProgram.owner_id == current_user.id)
        .order_by(WorkoutProgram.created_at.desc())
        .offset(skip)
        .limit(limit)
    )
    return result.scalars().all()


@router.post("/", response_model=WorkoutProgramResponse, status_code=status.HTTP_201_CREATED)
async def create_program(
    program_in: WorkoutProgramCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    db_program = WorkoutProgram(
        owner_id=current_user.id,
        title=program_in.title,
        description=program_in.description,
    )
    db.add(db_program)
    await db.commit()
    await db.refresh(db_program)
    return db_program


@router.get("/{program_id}", response_model=WorkoutProgramResponse)
async def read_program(
    program_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(WorkoutProgram).where(WorkoutProgram.id == program_id))
    program = result.scalar_one_or_none()
    if not program:
        raise HTTPException(status_code=404, detail="Програму не знайдено")
    if program.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає доступу")
    return program


@router.put("/{program_id}", response_model=WorkoutProgramResponse)
async def update_program(
    program_id: int,
    program_in: WorkoutProgramUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(WorkoutProgram).where(WorkoutProgram.id == program_id))
    program = result.scalar_one_or_none()
    if not program:
        raise HTTPException(status_code=404, detail="Програму не знайдено")
    if program.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    update_data = program_in.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(program, field, value)

    await db.commit()
    await db.refresh(program)
    return program


@router.delete("/{program_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_program(
    program_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Видаляє програму — пов'язані WorkoutDay видаляються автоматично через CASCADE."""
    result = await db.execute(select(WorkoutProgram).where(WorkoutProgram.id == program_id))
    program = result.scalar_one_or_none()
    if not program:
        raise HTTPException(status_code=404, detail="Програму не знайдено")
    if program.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    await db.delete(program)
    await db.commit()
    return None


# ==========================================
# ДНІ В ПРОГРАМІ (прямо через workout_days.program_id)
# ==========================================

@router.get("/{program_id}/days", response_model=List[WorkoutDayDetailResponse])
async def get_program_days(
    program_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(WorkoutProgram).where(WorkoutProgram.id == program_id))
    program = result.scalar_one_or_none()
    if not program or program.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає доступу до програми")

    days_result = await db.execute(
        _workout_day_detail_query()
        .where(WorkoutDay.program_id == program_id)
        .order_by(WorkoutDay.position.asc(), WorkoutDay.id.asc())
    )
    days = days_result.scalars().unique().all()
    return [await serialize_workout_day_detail(db, day, current_user.id) for day in days]


@router.post("/{program_id}/days", response_model=WorkoutDayDetailResponse, status_code=status.HTTP_201_CREATED)
async def add_new_day_to_program(
    program_id: int,
    body: ProgramDayCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(WorkoutProgram).where(WorkoutProgram.id == program_id))
    program = result.scalar_one_or_none()
    if not program or program.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    existing = await db.execute(select(WorkoutDay).where(WorkoutDay.program_id == program_id))
    items = existing.scalars().all()
    next_pos = max((d.position or 0 for d in items), default=0) + 1

    new_day = WorkoutDay(
        owner_id=current_user.id,
        program_id=program_id,
        position=next_pos,
        title=body.title,
        description=body.description,
    )
    db.add(new_day)
    await db.commit()

    refreshed = await db.execute(_workout_day_detail_query().where(WorkoutDay.id == new_day.id))
    day = refreshed.scalars().unique().one()
    return await serialize_workout_day_detail(db, day, current_user.id)


@router.post("/{program_id}/days/from-gallery/{gallery_day_id}", response_model=WorkoutDayDetailResponse, status_code=status.HTTP_201_CREATED)
async def add_gallery_day_to_program(
    program_id: int,
    gallery_day_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(WorkoutProgram).where(WorkoutProgram.id == program_id))
    program = result.scalar_one_or_none()
    if not program or program.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    template_result = await db.execute(
        select(WorkoutDay)
        .where(WorkoutDay.id == gallery_day_id, WorkoutDay.owner_id == current_user.id)
        .options(selectinload(WorkoutDay.exercises).selectinload(WorkoutExercise.sets))
    )
    template_day = template_result.scalars().unique().one_or_none()
    if not template_day:
        raise HTTPException(status_code=404, detail="Тренування з галереї не знайдено")

    existing = await db.execute(select(WorkoutDay).where(WorkoutDay.program_id == program_id))
    items = existing.scalars().all()
    next_pos = max((d.position or 0 for d in items), default=0) + 1

    cloned_day = WorkoutDay(
        owner_id=current_user.id,
        program_id=program_id,
        position=next_pos,
        source_workout_day_id=template_day.id,
        title=template_day.title,
        description=template_day.description,
    )
    db.add(cloned_day)
    await db.flush()

    for temp_ex in sorted(template_day.exercises, key=lambda x: x.position):
        cloned_ex = WorkoutExercise(
            workout_day_id=cloned_day.id,
            exercise_id=temp_ex.exercise_id,
            position=temp_ex.position,
            note=temp_ex.note,
        )
        db.add(cloned_ex)
        await db.flush()

        for temp_set in sorted(temp_ex.sets, key=lambda x: x.position):
            db.add(
                WorkoutSetTemplate(
                    workout_exercise_id=cloned_ex.id,
                    position=temp_set.position,
                    target_reps=temp_set.target_reps,
                    target_reps_max=temp_set.target_reps_max,
                    target_weight=temp_set.target_weight,
                    target_duration_sec=temp_set.target_duration_sec,
                    target_rpe=temp_set.target_rpe,
                    is_warmup=temp_set.is_warmup,
                )
            )

    await db.commit()
    refreshed = await db.execute(_workout_day_detail_query().where(WorkoutDay.id == cloned_day.id))
    day = refreshed.scalars().unique().one()
    return await serialize_workout_day_detail(db, day, current_user.id)


@router.delete("/{program_id}/days/{day_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_day_from_program(
    program_id: int,
    day_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    prog_result = await db.execute(select(WorkoutProgram).where(WorkoutProgram.id == program_id))
    program = prog_result.scalar_one_or_none()
    if not program or program.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає прав")

    day_result = await db.execute(
        select(WorkoutDay).where(
            WorkoutDay.id == day_id,
            WorkoutDay.program_id == program_id,
        )
    )
    day = day_result.scalar_one_or_none()
    if not day:
        raise HTTPException(status_code=404, detail="День програми не знайдено")

    await db.delete(day)
    await db.commit()
    return None
