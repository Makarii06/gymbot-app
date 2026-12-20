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


async def _validate_invite_for_user(
    db: AsyncSession,
    user: User,
    code: str,
) -> tuple[CoachInvite | None, User | None, str | None]:
    inv_res = await db.execute(select(CoachInvite).where(CoachInvite.code == code))
    invite = inv_res.scalar_one_or_none()

    if not invite or invite.expires_at < datetime.utcnow():
        if invite:
            await db.delete(invite)
            await db.commit()
        return (
            None,
            None,
            "Реферальне посилання від тренера не дійсне або вже використане. Попросіть тренера надіслати нове.",
        )

    if invite.trainer_id == user.id:
        return None, None, "Ви не можете стати учнем самому собі."

    tr_res = await db.execute(select(User).where(User.id == invite.trainer_id))
    trainer = tr_res.scalar_one_or_none()
    if not trainer:
        await db.delete(invite)
        await db.commit()
        return None, None, "Тренера не знайдено. Запрошення недійсне."

    return invite, trainer, None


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


@router.post("/check-invite", response_model=BotConsumeInviteResponse)
async def bot_check_invite(
    payload: BotConsumeInviteRequest,
    db: AsyncSession = Depends(get_db),
):
    """Перевіряє валідність інвайту, НЕ видаляючи його (код згорає лише при натисканні 'Прийняти')."""
    user_res = await db.execute(select(User).where(User.tg_id == payload.tg_id))
    user = user_res.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Користувача не знайдено")

    invite, trainer, error_reason = await _validate_invite_for_user(db, user, payload.code)
    if error_reason or not invite or not trainer:
        return BotConsumeInviteResponse(valid=False, reason=error_reason)

    trainer_name = trainer.full_name or trainer.username or "Тренер"
    return BotConsumeInviteResponse(
        valid=True,
        trainer_id=trainer.id,
        trainer_name=trainer_name,
    )


@router.post("/consume-invite", response_model=BotConsumeInviteResponse)
async def bot_consume_invite(
    payload: BotConsumeInviteRequest,
    db: AsyncSession = Depends(get_db),
):
    """Зворотна сумісність: також лише перевіряє інвайт без передчасного видалення."""
    return await bot_check_invite(payload, db)


@router.post("/accept-coach")
async def bot_accept_coach(
    payload: BotAcceptCoachRequest,
    db: AsyncSession = Depends(get_db),
):
    """Підтверджує прив'язку учня до тренера за кодом інвайту та видаляє код в тій самій транзакції."""
    user_res = await db.execute(select(User).where(User.tg_id == payload.tg_id))
    student = user_res.scalar_one_or_none()
    if not student:
        raise HTTPException(status_code=404, detail="Користувача не знайдено")

    invite, trainer, error_reason = await _validate_invite_for_user(db, student, payload.code)
    if error_reason or not invite or not trainer:
        return {"status": "invalid", "reason": error_reason}

    cutoff_date = None if payload.view_full_history else date.today()

    rel_res = await db.execute(
        select(TrainerRelationship).where(
            and_(
                TrainerRelationship.trainer_id == trainer.id,
                TrainerRelationship.student_id == student.id,
            )
        )
    )
    rel = rel_res.scalar_one_or_none()
    if not rel:
        rel = TrainerRelationship(
            trainer_id=trainer.id,
            student_id=student.id,
            status="ACTIVE",
            can_view_history_after=cutoff_date,
        )
        db.add(rel)
    else:
        rel.status = "ACTIVE"
        rel.can_view_history_after = cutoff_date

    await db.delete(invite)
    await db.commit()

    trainer_name = trainer.full_name or trainer.username or "Тренер"
    return {
        "status": "ok",
        "trainer_name": trainer_name,
        "can_view_history_after": cutoff_date,
    }
