from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import verify_internal_secret
from app.database import get_db
from app.models import CoachInvite, TrainerRelationship, User
from app.schemas import (
    BotAcceptCoachRequest,
    BotConsumeInviteRequest,
    BotConsumeInviteResponse,
    BotRegisterUserRequest,
    BotRegisterUserResponse,
)

router = APIRouter(
    prefix="/api/internal/bot",
    tags=["Internal Bot"],
    dependencies=[Depends(verify_internal_secret)],
)


@router.post("/register-user", response_model=BotRegisterUserResponse)
async def bot_register_user(
    payload: BotRegisterUserRequest,
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(User).where(User.tg_id == payload.tg_id))
    user = res.scalar_one_or_none()
    is_new = False

    if not user:
        user = User(
            tg_id=payload.tg_id,
            username=payload.username,
            full_name=payload.full_name,
            is_trainer=False,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
        is_new = True
    else:
        changed = False
        if payload.username and user.username != payload.username:
            user.username = payload.username
            changed = True
        if payload.full_name and user.full_name != payload.full_name:
            user.full_name = payload.full_name
            changed = True
        if changed:
            await db.commit()

    return BotRegisterUserResponse(user_id=user.id, is_new_user=is_new)


@router.post("/consume-invite", response_model=BotConsumeInviteResponse)
async def bot_consume_invite(
    payload: BotConsumeInviteRequest,
    db: AsyncSession = Depends(get_db),
):
    user_res = await db.execute(select(User).where(User.tg_id == payload.tg_id))
    user = user_res.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Користувача не знайдено")

    inv_res = await db.execute(select(CoachInvite).where(CoachInvite.code == payload.code))
    invite = inv_res.scalar_one_or_none()

    if not invite or invite.expires_at < datetime.utcnow():
        if invite:
            await db.delete(invite)
            await db.commit()
        return BotConsumeInviteResponse(
            valid=False,
            reason="Реферальне посилання від тренера не дійсне або прострочене. Попросіть тренера надіслати нове.",
        )

    if invite.trainer_id == user.id:
        return BotConsumeInviteResponse(
            valid=False,
            reason="Ви не можете стати учнем самому собі.",
        )

    tr_res = await db.execute(select(User).where(User.id == invite.trainer_id))
    trainer = tr_res.scalar_one_or_none()
    trainer_name = trainer.full_name if trainer and trainer.full_name else "Тренер"
    trainer_id = invite.trainer_id

    await db.delete(invite)
    await db.commit()

    return BotConsumeInviteResponse(
        valid=True,
        trainer_id=trainer_id,
        trainer_name=trainer_name,
    )


@router.post("/accept-coach")
async def bot_accept_coach(
    payload: BotAcceptCoachRequest,
    db: AsyncSession = Depends(get_db),
):
    user_res = await db.execute(select(User).where(User.tg_id == payload.tg_id))
    student = user_res.scalar_one_or_none()
    if not student:
        raise HTTPException(status_code=404, detail="Користувача не знайдено")

    if student.id == payload.trainer_id:
        raise HTTPException(status_code=400, detail="Не можна додати себе")

    cutoff_date = None if payload.view_full_history else date.today()

    rel_res = await db.execute(
        select(TrainerRelationship).where(
            and_(
                TrainerRelationship.trainer_id == payload.trainer_id,
                TrainerRelationship.student_id == student.id,
            )
        )
    )
    rel = rel_res.scalar_one_or_none()
    if not rel:
        rel = TrainerRelationship(
            trainer_id=payload.trainer_id,
            student_id=student.id,
            status="ACTIVE",
            can_view_history_after=cutoff_date,
        )
        db.add(rel)
    else:
        rel.status = "ACTIVE"
        rel.can_view_history_after = cutoff_date

    await db.commit()

    tr_res = await db.execute(select(User).where(User.id == payload.trainer_id))
    trainer = tr_res.scalar_one_or_none()
    trainer_name = trainer.full_name if trainer and trainer.full_name else "Тренер"
    return {
        "status": "ok",
        "trainer_name": trainer_name,
        "can_view_history_after": cutoff_date,
    }
