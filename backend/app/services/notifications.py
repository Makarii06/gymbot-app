import html
from datetime import date
import httpx

from app.config import settings


async def _send_telegram_message(chat_id: int, text: str) -> None:
    if not settings.BOT_TOKEN or not chat_id:
        return
    url = f"https://api.telegram.org/bot{settings.BOT_TOKEN}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            await client.post(
                url,
                json={"chat_id": chat_id, "text": text, "parse_mode": "HTML"},
            )
    except Exception:
        # Сповіщення не повинні ламати основний API-запит
        pass


async def notify_session_assigned(
    student_tg_id: int,
    trainer_name: str,
    session_title: str,
    planned_date: date,
) -> None:
    date_str = planned_date.strftime("%d.%m.%Y")
    safe_trainer = html.escape(trainer_name)
    safe_title = html.escape(session_title)
    text = (
        f"🏋️‍♂️ <b>Нове тренування від тренера {safe_trainer}</b>\n\n"
        f"📋 <b>{safe_title}</b>\n"
        f"📅 Дата: {date_str}"
    )
    await _send_telegram_message(student_tg_id, text)


async def notify_session_finished(
    trainer_tg_id: int,
    student_name: str,
    session_title: str,
) -> None:
    safe_student = html.escape(student_name)
    safe_title = html.escape(session_title)
    text = (
        f"✅ <b>Учень {safe_student} завершив тренування</b>\n\n"
        f"📋 {safe_title}"
    )
    await _send_telegram_message(trainer_tg_id, text)
