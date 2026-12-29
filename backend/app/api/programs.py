from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import and_, desc
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from app.api.workout_days import _workout_day_detail_query, serialize_workout_day_detail
from app.auth import get_current_user
from app.database import get_db
from app.models import (
    Exercise,
    ExerciseMuscle,
    MuscleGroup,
    TrainerRelationship,
    TrainingSession,
    User,
    WorkoutDay,
    WorkoutExercise,
    WorkoutProgram,
    WorkoutSetTemplate,
)
from app.schemas import (
    NextProgramDayResponse,
    ProgramDayCreate,
    ProgramFromDraftCreate,
    ProgramFromDraftResponse,
    WorkoutDayDetailResponse,
    WorkoutProgramCloneRequest,
    WorkoutProgramCreate,
    WorkoutProgramResponse,
    WorkoutProgramUpdate,
)
from app.services.exercises import ensure_exercise_accessible

router = APIRouter(prefix="/api/programs", tags=["Programs"])


async def _validate_assigned_student(
    db: AsyncSession,
    trainer_id: int,
    assigned_student_id: Optional[int],
) -> None:
    if assigned_student_id is None:
        return
    res = await db.execute(
        select(TrainerRelationship).where(
            TrainerRelationship.trainer_id == trainer_id,
            TrainerRelationship.student_id == assigned_student_id,
            TrainerRelationship.status == "ACTIVE",
        )
    )
    if res.scalar_one_or_none() is None:
        raise HTTPException(
            status_code=403,
            detail="Можна прив'язати програму лише до вашого активного учня",
        )


async def _serialize_programs(
    db: AsyncSession,
    programs: List[WorkoutProgram],
) -> List[dict]:
    if not programs:
        return []
    program_ids = [p.id for p in programs]

    days_res = await db.execute(
        select(WorkoutDay)
        .where(WorkoutDay.program_id.in_(program_ids))
        .options(
            selectinload(WorkoutDay.exercises).selectinload(WorkoutExercise.sets),
            selectinload(WorkoutDay.exercises)
            .selectinload(WorkoutExercise.exercise)
            .selectinload(Exercise.muscles)
            .selectinload(ExerciseMuscle.muscle_group),
        )
        .order_by(WorkoutDay.position.asc(), WorkoutDay.id.asc())
    )
    days_by_prog: dict[int, List[WorkoutDay]] = {}
    for d in days_res.scalars().unique().all():
        if d.program_id is not None:
            days_by_prog.setdefault(d.program_id, []).append(d)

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

    student_ids = {p.assigned_student_id for p in programs if p.assigned_student_id is not None}
    names_map: dict[int, str] = {}
    if student_ids:
        u_res = await db.execute(select(User).where(User.id.in_(student_ids)))
        for u in u_res.scalars().all():
            names_map[u.id] = u.full_name or u.username or f"#{u.id}"

    result: List[dict] = []
    for p in programs:
        p_days = days_by_prog.get(p.id, [])
        day_titles = [d.title for d in p_days if d.title]
        exercise_count = 0
        working_sets_count = 0
        leaf_totals: dict[str, float] = {}
        l1_totals: dict[int, float] = {}

        for d in p_days:
            for we in d.exercises:
                exercise_count += 1
                work_sets = [st for st in we.sets if not st.is_warmup]
                working_sets_count += len(work_sets)
                if not work_sets or not we.exercise or not we.exercise.muscles:
                    continue
                em_list = [em for em in we.exercise.muscles if em.muscle_group_id in groups_by_id]
                if not em_list:
                    continue
                set_count = len(work_sets)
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

        result.append(
            {
                "id": p.id,
                "owner_id": p.owner_id,
                "assigned_student_id": p.assigned_student_id,
                "assigned_student_name": names_map.get(p.assigned_student_id)
                if p.assigned_student_id is not None
                else None,
                "source_program_id": p.source_program_id,
                "title": p.title,
                "description": p.description,
                "days_count": len(p_days),
                "day_titles": day_titles,
                "exercise_count": exercise_count,
                "working_sets_count": working_sets_count,
                "top_muscles": top_muscles,
                "muscle_highlights": muscle_highlights,
                "created_at": p.created_at,
            }
        )
    return result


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
    return await _serialize_programs(db, result.scalars().all())


@router.post("/", response_model=WorkoutProgramResponse, status_code=status.HTTP_201_CREATED)
async def create_program(
    program_in: WorkoutProgramCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await _validate_assigned_student(db, current_user.id, program_in.assigned_student_id)
    db_program = WorkoutProgram(
        owner_id=current_user.id,
        assigned_student_id=program_in.assigned_student_id,
        title=program_in.title,
        description=program_in.description,
    )
    db.add(db_program)
    await db.commit()
    await db.refresh(db_program)
    return (await _serialize_programs(db, [db_program]))[0]


@router.post("/from-draft", response_model=ProgramFromDraftResponse, status_code=status.HTTP_201_CREATED)
async def save_program_from_draft(
    data: ProgramFromDraftCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await _validate_assigned_student(db, current_user.id, data.assigned_student_id)
    existing_days_by_id: dict[int, WorkoutDay] = {}

    if data.program_id is not None:
        res = await db.execute(
            select(WorkoutProgram)
            .where(WorkoutProgram.id == data.program_id)
            .options(
                selectinload(WorkoutProgram.days)
                .selectinload(WorkoutDay.exercises)
                .selectinload(WorkoutExercise.sets)
            )
        )
        db_program = res.scalars().unique().one_or_none()
        if not db_program:
            raise HTTPException(status_code=404, detail="Програму не знайдено")
        if db_program.owner_id != current_user.id:
            raise HTTPException(status_code=403, detail="Немає прав для редагування цієї програми")
        db_program.title = data.title.strip()
        db_program.description = data.description.strip() if data.description else None
        db_program.assigned_student_id = data.assigned_student_id
        existing_days_by_id = {d.id: d for d in db_program.days}
    else:
        db_program = WorkoutProgram(
            owner_id=current_user.id,
            assigned_student_id=data.assigned_student_id,
            title=data.title.strip(),
            description=data.description.strip() if data.description else None,
        )
        db.add(db_program)
        await db.flush()

    keep_day_ids: set[int] = set()
    day_id_map: dict[str, int] = {}

    for d_idx, day_in in enumerate(data.days):
        if day_in.day_id is not None and day_in.day_id in existing_days_by_id:
            db_day = existing_days_by_id[day_in.day_id]
            keep_day_ids.add(db_day.id)
            db_day.title = day_in.title.strip()
            db_day.description = day_in.description.strip() if day_in.description else None
            db_day.position = d_idx + 1
            for old_ex in list(db_day.exercises):
                await db.delete(old_ex)
            await db.flush()
        else:
            db_day = WorkoutDay(
                owner_id=current_user.id,
                program_id=db_program.id,
                position=d_idx + 1,
                title=day_in.title.strip(),
                description=day_in.description.strip() if day_in.description else None,
            )
            db.add(db_day)
            await db.flush()

        if day_in.temp_id:
            day_id_map[day_in.temp_id] = db_day.id

        for e_idx, ex_item in enumerate(day_in.exercises):
            ex = await ensure_exercise_accessible(db, ex_item.exercise_id, current_user)
            we = WorkoutExercise(
                workout_day_id=db_day.id,
                exercise_id=ex.id,
                position=e_idx + 1,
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

    for old_id, old_day in existing_days_by_id.items():
        if old_id not in keep_day_ids:
            await db.delete(old_day)

    await db.commit()
    await db.refresh(db_program)
    serialized = (await _serialize_programs(db, [db_program]))[0]
    return ProgramFromDraftResponse(program=serialized, day_id_map=day_id_map)


@router.get("/next-day", response_model=NextProgramDayResponse)
async def get_my_next_program_day(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    prog_res = await db.execute(
        select(WorkoutProgram)
        .where(
            and_(
                WorkoutProgram.owner_id == current_user.id,
                WorkoutProgram.assigned_student_id.is_(None),
            )
        )
        .options(selectinload(WorkoutProgram.days))
        .order_by(desc(WorkoutProgram.created_at), desc(WorkoutProgram.id))
        .limit(1)
    )
    program = prog_res.scalars().unique().one_or_none()
    if not program or not program.days:
        return NextProgramDayResponse()

    ordered_days = sorted(program.days, key=lambda d: (d.position or 0, d.id))
    day_ids = [d.id for d in ordered_days]

    last_sess_res = await db.execute(
        select(TrainingSession)
        .where(
            and_(
                TrainingSession.owner_id == current_user.id,
                TrainingSession.source_workout_day_id.in_(day_ids),
            )
        )
        .order_by(desc(TrainingSession.planned_date), desc(TrainingSession.id))
        .limit(1)
    )
    last_sess = last_sess_res.scalar_one_or_none()
    if not last_sess or last_sess.source_workout_day_id not in day_ids:
        return NextProgramDayResponse(
            program_id=program.id,
            next_day_id=ordered_days[0].id,
            last_day_id=None,
            last_session_date=None,
        )

    last_idx = day_ids.index(last_sess.source_workout_day_id)
    next_idx = (last_idx + 1) % len(day_ids)
    return NextProgramDayResponse(
        program_id=program.id,
        next_day_id=day_ids[next_idx],
        last_day_id=last_sess.source_workout_day_id,
        last_session_date=last_sess.planned_date,
    )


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
    return (await _serialize_programs(db, [program]))[0]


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

    fields = program_in.model_fields_set
    if "title" in fields and program_in.title is not None:
        program.title = program_in.title
    if "description" in fields:
        program.description = program_in.description
    if "assigned_student_id" in fields:
        await _validate_assigned_student(db, current_user.id, program_in.assigned_student_id)
        program.assigned_student_id = program_in.assigned_student_id

    await db.commit()
    await db.refresh(program)
    return (await _serialize_programs(db, [program]))[0]


@router.post("/{program_id}/clone", response_model=WorkoutProgramResponse, status_code=status.HTTP_201_CREATED)
async def clone_program(
    program_id: int,
    body: WorkoutProgramCloneRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Глибоко клонує програму разом з днями, вправами та шаблонами підходів (наприклад, для учня)."""
    res = await db.execute(
        select(WorkoutProgram)
        .where(WorkoutProgram.id == program_id)
        .options(
            selectinload(WorkoutProgram.days)
            .selectinload(WorkoutDay.exercises)
            .selectinload(WorkoutExercise.sets)
        )
    )
    source = res.scalars().unique().one_or_none()
    if not source:
        raise HTTPException(status_code=404, detail="Програму не знайдено")
    if source.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Немає доступу")

    await _validate_assigned_student(db, current_user.id, body.assigned_student_id)

    cloned = WorkoutProgram(
        owner_id=current_user.id,
        assigned_student_id=body.assigned_student_id,
        source_program_id=source.id,
        title=(body.title.strip() if body.title and body.title.strip() else f"{source.title} (копія)"),
        description=source.description,
    )
    db.add(cloned)
    await db.flush()

    for day in sorted(source.days, key=lambda d: (d.position or 0, d.id)):
        new_day = WorkoutDay(
            owner_id=current_user.id,
            program_id=cloned.id,
            position=day.position,
            source_workout_day_id=day.id,
            title=day.title,
            description=day.description,
        )
        db.add(new_day)
        await db.flush()

        for we in sorted(day.exercises, key=lambda x: x.position):
            new_we = WorkoutExercise(
                workout_day_id=new_day.id,
                exercise_id=we.exercise_id,
                position=we.position,
                note=we.note,
            )
            db.add(new_we)
            await db.flush()

            for wst in sorted(we.sets, key=lambda x: x.position):
                db.add(
                    WorkoutSetTemplate(
                        workout_exercise_id=new_we.id,
                        position=wst.position,
                        target_reps=wst.target_reps,
                        target_reps_max=wst.target_reps_max,
                        target_weight=wst.target_weight,
                        target_duration_sec=wst.target_duration_sec,
                        target_rpe=wst.target_rpe,
                        is_warmup=wst.is_warmup,
                    )
                )

    await db.commit()
    await db.refresh(cloned)
    return (await _serialize_programs(db, [cloned]))[0]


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
