import secrets
from datetime import date as date_type, datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.config import settings
from app.database import get_db
from app.models import CoachInvite, TrainerRelationship, TrainingSession, User
from app.schemas import (
    CoachingInviteResponse,
    TrainerRelationshipResponse,
    TrainingSessionResponse,
    UserResponse,
)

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
        select(TrainingSession.owner_id).where(
            and_(
                TrainingSession.owner_id.in_(student_ids),
                TrainingSession.status == "IN_PROGRESS",
                TrainingSession.planned_date == date_type.today(),
            )
        )
    )
    active_student_ids = set(active_sessions_result.scalars().all())

    response = []
    for r in relationships:
        if r.student_id in users_dict:
            response.append(
                {
                    "id": r.id,
                    "trainer_id": r.trainer_id,
                    "student_id": r.student_id,
                    "status": r.status,
                    "can_view_history_after": r.can_view_history_after,
                    "created_at": r.created_at,
                    "has_active_session": r.student_id in active_student_ids,
                    "user_info": users_dict[r.student_id],
                }
            )
    return response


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
        .order_by(TrainingSession.planned_date, TrainingSession.created_at)
    )
    if rel.can_view_history_after:
        query = query.where(TrainingSession.planned_date >= rel.can_view_history_after)
    if date_from:
        query = query.where(TrainingSession.planned_date >= date_from)
    if date_to:
        query = query.where(TrainingSession.planned_date <= date_to)

    sessions_result = await db.execute(query)
    return sessions_result.scalars().all()
