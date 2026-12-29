import secrets
from datetime import date as date_type, datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import and_, desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user
from app.config import settings
from app.database import get_db
from app.models import (
    CoachInvite,
    SessionExercise,
    TrainerRelationship,
    TrainingSession,
    User,
    WorkoutDay,
    WorkoutProgram,
)
from app.schemas import (
    CoachingInviteResponse,
    LiveSessionItem,
    NextProgramDayResponse,
    TrainerNoteUpdate,
    TrainerRelationshipResponse,
    TrainingSessionResponse,
    UnreviewedSessionItem,
    UserResponse,
)
from app.services.sessions import serialize_session_summary_list, session_list_summary_options

router = APIRouter(prefix="/api/coaching", tags=["Coaching"])


@router.post("/become-trainer", response_model=UserResponse)
async def become_trainer(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not current_user.is_trainer:
        current_user.is_trainer = True
        db.add(current_user)
        await db.commit()
        await db.refresh(current_user)
    return {
        "id": current_user.id,
        "tg_id": current_user.tg_id,
        "username": current_user.username,
        "full_name": current_user.full_name,
        "is_trainer": current_user.is_trainer,
        "is_admin": current_user.tg_id in settings.admin_tg_ids,
        "created_at": current_user.created_at,
    }


@router.get("/invite-link", response_model=CoachingInviteResponse)
async def get_invite_link(
    force_new: bool = False,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not current_user.is_trainer:
        raise HTTPException(status_code=403, detail="Тільки тренери можуть генерувати посилання")

    bot_username = settings.BOT_USERNAME

    if not force_new:
        result = await db.execute(
            select(CoachInvite).where(CoachInvite.trainer_id == current_user.id)
        )
        existing = result.scalars().first()
        if existing and existing.expires_at > datetime.utcnow():
            url = f"https://t.me/{bot_username}?start={existing.code}"
            return CoachingInviteResponse(code=existing.code, url=url, expires_at=existing.expires_at)

    await db.execute(
        CoachInvite.__table__.delete().where(CoachInvite.trainer_id == current_user.id)
    )

    code = f"coach_{current_user.id}_{secrets.token_hex(4)}"
    expires_at = datetime.utcnow() + timedelta(days=3650)
    invite = CoachInvite(trainer_id=current_user.id, code=code, expires_at=expires_at)
    db.add(invite)
    await db.commit()

    url = f"https://t.me/{bot_username}?start={code}"
    return CoachingInviteResponse(code=code, url=url, expires_at=expires_at)


@router.get("/trainers", response_model=List[TrainerRelationshipResponse])
async def get_my_trainers(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(TrainerRelationship).where(TrainerRelationship.student_id == current_user.id)
    )
    relationships = result.scalars().all()
    if not relationships:
        return []

    trainer_ids = [r.trainer_id for r in relationships]
    users_result = await db.execute(select(User).where(User.id.in_(trainer_ids)))
    users_dict = {u.id: u for u in users_result.scalars().all()}

    response = []
    for r in relationships:
        if r.trainer_id in users_dict:
            response.append(
                {
                    "id": r.id,
                    "trainer_id": r.trainer_id,
                    "student_id": r.student_id,
                    "status": r.status,
                    "can_view_history_after": r.can_view_history_after,
                    "created_at": r.created_at,
                    "has_active_session": False,
                    "user_info": users_dict[r.trainer_id],
                }
            )
    return response


@router.delete("/trainers/{trainer_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_trainer(
    trainer_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(TrainerRelationship).where(
            and_(
                TrainerRelationship.student_id == current_user.id,
                TrainerRelationship.trainer_id == trainer_id,
            )
        )
    )
    rel = result.scalar_one_or_none()
    if rel:
        await db.delete(rel)
        await db.commit()
    return None


@router.delete("/students/{student_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_student(
    student_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not current_user.is_trainer:
        raise HTTPException(status_code=403, detail="Тільки тренери можуть видаляти учнів")

    result = await db.execute(
        select(TrainerRelationship).where(
            and_(
                TrainerRelationship.trainer_id == current_user.id,
                TrainerRelationship.student_id == student_id,
            )
        )
    )
    rel = result.scalar_one_or_none()
    if rel:
        await db.delete(rel)
        await db.commit()
    return None


@router.get("/students", response_model=List[TrainerRelationshipResponse])
async def get_my_students(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not current_user.is_trainer:
        return []

    result = await db.execute(
        select(TrainerRelationship).where(TrainerRelationship.trainer_id == current_user.id)
    )
    relationships = result.scalars().all()
    if not relationships:
        return []

    student_ids = [r.student_id for r in relationships]
    users_result = await db.execute(select(User).where(User.id.in_(student_ids)))
    users_dict = {u.id: u for u in users_result.scalars().all()}

    active_sessions_result = await db.execute(
        select(TrainingSession)
        .where(
            and_(
                TrainingSession.owner_id.in_(student_ids),
                TrainingSession.status == "IN_PROGRESS",
            )
        )
        .options(selectinload(TrainingSession.exercises).selectinload(SessionExercise.sets))
        .order_by(desc(TrainingSession.started_at), desc(TrainingSession.id))
    )
    active_by_student: dict[int, TrainingSession] = {}
    for s in active_sessions_result.scalars().unique().all():
        if s.owner_id not in active_by_student:
            active_by_student[s.owner_id] = s

    # Підрахунок неперевірених DONE-сесій (призначених цим тренером)
    rel_by_student = {r.student_id: r for r in relationships}
    unrev_res = await db.execute(
        select(TrainingSession).where(
            and_(
                TrainingSession.owner_id.in_(student_ids),
                TrainingSession.trainer_id == current_user.id,
                TrainingSession.status == "DONE",
                TrainingSession.reviewed_at.is_(None),
            )
        )
    )
    unreviewed_counts: dict[int, int] = {}
    for s in unrev_res.scalars().all():
        rel = rel_by_student.get(s.owner_id)
        if rel and rel.can_view_history_after and s.planned_date < rel.can_view_history_after:
            continue
        unreviewed_counts[s.owner_id] = unreviewed_counts.get(s.owner_id, 0) + 1

    response = []
    for r in relationships:
        if r.student_id in users_dict:
            active_s = active_by_student.get(r.student_id)
            active_completed = 0
            active_total = 0
            if active_s:
                for se in active_s.exercises:
                    for st in se.sets:
                        active_total += 1
                        if st.completed:
                            active_completed += 1
            response.append(
                {
                    "id": r.id,
                    "trainer_id": r.trainer_id,
                    "student_id": r.student_id,
                    "status": r.status,
                    "can_view_history_after": r.can_view_history_after,
                    "trainer_note": r.trainer_note,
                    "created_at": r.created_at,
                    "has_active_session": active_s is not None,
                    "active_session_id": active_s.id if active_s else None,
                    "active_session_title": active_s.title if active_s else None,
                    "active_completed_sets": active_completed,
                    "active_total_sets": active_total,
                    "unreviewed_count": unreviewed_counts.get(r.student_id, 0),
                    "user_info": users_dict[r.student_id],
                }
            )
    return response


@router.patch("/students/{student_id}/note", response_model=TrainerNoteUpdate)
async def update_trainer_student_note(
    student_id: int,
    payload: TrainerNoteUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(TrainerRelationship).where(
            and_(
                TrainerRelationship.trainer_id == current_user.id,
                TrainerRelationship.student_id == student_id,
                TrainerRelationship.status == "ACTIVE",
            )
        )
    )
    rel = result.scalar_one_or_none()
    if not rel:
        raise HTTPException(status_code=403, detail="Це не ваш активний учень")

    cleaned = (payload.note or "").strip()
    rel.trainer_note = cleaned or None
    await db.commit()
    return TrainerNoteUpdate(note=rel.trainer_note)


@router.get("/live-sessions", response_model=List[LiveSessionItem])
async def get_live_sessions(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not current_user.is_trainer:
        return []

    rel_res = await db.execute(
        select(TrainerRelationship).where(
            and_(
                TrainerRelationship.trainer_id == current_user.id,
                TrainerRelationship.status == "ACTIVE",
            )
        )
    )
    rels = rel_res.scalars().all()
    if not rels:
        return []

    student_ids = [r.student_id for r in rels]
    users_res = await db.execute(select(User).where(User.id.in_(student_ids)))
    names = {u.id: (u.full_name or u.username or f"#{u.id}") for u in users_res.scalars().all()}

    sess_res = await db.execute(
        select(TrainingSession)
        .where(
            and_(
                TrainingSession.owner_id.in_(student_ids),
                TrainingSession.status == "IN_PROGRESS",
            )
        )
        .options(
            selectinload(TrainingSession.exercises).selectinload(SessionExercise.sets),
            selectinload(TrainingSession.exercises).selectinload(SessionExercise.exercise),
        )
        .order_by(desc(TrainingSession.started_at), desc(TrainingSession.id))
    )

    items: list[LiveSessionItem] = []
    for s in sess_res.scalars().unique().all():
        completed = 0
        total = 0
        current_ex_name: Optional[str] = None
        for se in sorted(s.exercises, key=lambda x: x.position):
            ex_incomplete = False
            for st in se.sets:
                total += 1
                if st.completed:
                    completed += 1
                else:
                    ex_incomplete = True
            if current_ex_name is None and ex_incomplete and se.exercise:
                current_ex_name = se.exercise.name
        items.append(
            LiveSessionItem(
                session_id=s.id,
                student_id=s.owner_id,
                student_name=names.get(s.owner_id, f"#{s.owner_id}"),
                title=s.title,
                started_at=s.started_at,
                completed_sets=completed,
                total_sets=total,
                current_exercise_name=current_ex_name,
            )
        )
    return items


@router.get("/unreviewed-sessions", response_model=List[UnreviewedSessionItem])
async def get_unreviewed_sessions(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not current_user.is_trainer:
        return []

    rel_res = await db.execute(
        select(TrainerRelationship).where(
            and_(
                TrainerRelationship.trainer_id == current_user.id,
                TrainerRelationship.status == "ACTIVE",
            )
        )
    )
    rels = rel_res.scalars().all()
    if not rels:
        return []

    rel_by_student = {r.student_id: r for r in rels}
    student_ids = list(rel_by_student.keys())
    users_res = await db.execute(select(User).where(User.id.in_(student_ids)))
    names = {u.id: (u.full_name or u.username or f"#{u.id}") for u in users_res.scalars().all()}

    sess_res = await db.execute(
        select(TrainingSession)
        .where(
            and_(
                TrainingSession.owner_id.in_(student_ids),
                TrainingSession.trainer_id == current_user.id,
                TrainingSession.status == "DONE",
                TrainingSession.reviewed_at.is_(None),
            )
        )
        .options(selectinload(TrainingSession.exercises).selectinload(SessionExercise.sets))
        .order_by(desc(TrainingSession.finished_at), desc(TrainingSession.planned_date), desc(TrainingSession.id))
        .limit(30)
    )

    items: list[UnreviewedSessionItem] = []
    for s in sess_res.scalars().unique().all():
        rel = rel_by_student.get(s.owner_id)
        if rel and rel.can_view_history_after and s.planned_date < rel.can_view_history_after:
            continue

        planned_sets = 0
        completed_sets = 0
        extra_sets = 0
        rpe_deltas: list[float] = []
        for se in s.exercises:
            for st in se.sets:
                if st.is_extra:
                    if st.completed:
                        extra_sets += 1
                    continue
                planned_sets += 1
                if st.completed:
                    completed_sets += 1
                    if st.actual_rpe is not None and st.planned_rpe is not None:
                        rpe_deltas.append(float(st.actual_rpe) - float(st.planned_rpe))

        avg_rpe_delta = round(sum(rpe_deltas) / len(rpe_deltas), 2) if rpe_deltas else None
        items.append(
            UnreviewedSessionItem(
                session_id=s.id,
                student_id=s.owner_id,
                student_name=names.get(s.owner_id, f"#{s.owner_id}"),
                title=s.title,
                planned_date=s.planned_date,
                finished_at=s.finished_at,
                completed_sets=completed_sets,
                planned_sets=planned_sets,
                extra_sets=extra_sets,
                avg_rpe_delta=avg_rpe_delta,
                feedback_rating=s.student_feedback_rating,
                feedback_comment=s.student_feedback_comment,
            )
        )
    return items


@router.get("/students/{student_id}/next-program-day", response_model=NextProgramDayResponse)
async def get_next_program_day(
    student_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rel_res = await db.execute(
        select(TrainerRelationship).where(
            and_(
                TrainerRelationship.trainer_id == current_user.id,
                TrainerRelationship.student_id == student_id,
                TrainerRelationship.status == "ACTIVE",
            )
        )
    )
    if rel_res.scalar_one_or_none() is None:
        raise HTTPException(status_code=403, detail="Це не ваш активний учень")

    prog_res = await db.execute(
        select(WorkoutProgram)
        .where(
            and_(
                WorkoutProgram.owner_id == current_user.id,
                WorkoutProgram.assigned_student_id == student_id,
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
                TrainingSession.owner_id == student_id,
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


@router.get("/students/{student_id}/sessions", response_model=List[TrainingSessionResponse])
async def get_student_sessions(
    student_id: int,
    date_from: Optional[date_type] = None,
    date_to: Optional[date_type] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(TrainerRelationship).where(
            and_(
                TrainerRelationship.trainer_id == current_user.id,
                TrainerRelationship.student_id == student_id,
                TrainerRelationship.status == "ACTIVE",
            )
        )
    )
    rel = result.scalar_one_or_none()
    if not rel:
        raise HTTPException(status_code=403, detail="Це не ваш активний учень")

    query = (
        select(TrainingSession)
        .where(TrainingSession.owner_id == student_id)
        .options(*session_list_summary_options())
        .order_by(TrainingSession.planned_date, TrainingSession.created_at)
    )
    if rel.can_view_history_after:
        query = query.where(TrainingSession.planned_date >= rel.can_view_history_after)
    if date_from:
        query = query.where(TrainingSession.planned_date >= date_from)
    if date_to:
        query = query.where(TrainingSession.planned_date <= date_to)

    sessions_result = await db.execute(query)
    return await serialize_session_summary_list(db, sessions_result.scalars().unique().all())
