import asyncio
import html
import os

import httpx
from aiogram import Bot, Dispatcher, F, types
from aiogram.filters import CommandObject, CommandStart
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo

BOT_TOKEN = os.getenv("BOT_TOKEN", "")
WEBAPP_URL = os.getenv("NGROK_DOMAIN", "http://localhost:8080")
BACKEND_INTERNAL_URL = os.getenv("BACKEND_INTERNAL_URL", "http://backend:8000").rstrip("/")
INTERNAL_API_SECRET = os.getenv("INTERNAL_API_SECRET", "gymbot-internal-dev-secret")

if WEBAPP_URL and not WEBAPP_URL.startswith("http"):
    WEBAPP_URL = f"https://{WEBAPP_URL}"

bot = Bot(token=BOT_TOKEN)
dp = Dispatcher()


async def _call_backend(path: str, payload: dict) -> dict:
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(
            f"{BACKEND_INTERNAL_URL}{path}",
            json=payload,
            headers={"X-Internal-Secret": INTERNAL_API_SECRET},
        )
        resp.raise_for_status()
        return resp.json()


@dp.message(CommandStart())
async def cmd_start(message: types.Message, command: CommandObject):
    tg_id = message.from_user.id
    first_name = message.from_user.first_name or ""
    last_name = message.from_user.last_name or ""
    username = message.from_user.username
    full_name = f"{first_name} {last_name}".strip() or f"User_{tg_id}"
    safe_first_name = html.escape(first_name or "атлете")

    args = command.args
    url_with_params = WEBAPP_URL

    try:
        reg_res = await _call_backend(
            "/api/internal/bot/register-user",
            {"tg_id": tg_id, "username": username, "full_name": full_name},
        )
        is_new_user = bool(reg_res.get("is_new_user", False))
    except Exception as exc:
        print(f"[BOT] Помилка реєстрації користувача: {exc}")
        await message.answer("Тимчасова помилка сервера. Спробуйте ще раз через кілька секунд.")
        return

    if args and args.startswith("coach_"):
        try:
            inv_res = await _call_backend(
                "/api/internal/bot/check-invite",
                {"tg_id": tg_id, "code": args},
            )
        except Exception as exc:
            print(f"[BOT] Помилка перевірки інвайту: {exc}")
            await message.answer("Не вдалося перевірити запрошення. Спробуйте пізніше.")
            return

        if not inv_res.get("valid"):
            await message.answer(inv_res.get("reason") or "Запрошення недійсне.")
            return

        safe_trainer_name = html.escape(inv_res.get("trainer_name") or "Тренер")
        kb = InlineKeyboardMarkup(
            inline_keyboard=[
                [
                    InlineKeyboardButton(
                        text="✅ Дозволити всю історію",
                        callback_data=f"accept_all:{args}",
                    )
                ],
                [
                    InlineKeyboardButton(
                        text="📅 Лише нові тренування",
                        callback_data=f"accept_future:{args}",
                    )
                ],
                [
                    InlineKeyboardButton(
                        text="❌ Відхилити",
                        callback_data="decline_coach",
                    )
                ],
            ]
        )
        await message.answer(
            f"🏋️‍♂️ <b>{safe_trainer_name}</b> хоче стати вашим тренером.\n\n"
            f"Оберіть рівень доступу до вашої історії тренувань:",
            reply_markup=kb,
            parse_mode="HTML",
        )
        return

    if args:
        url_with_params = f"{WEBAPP_URL}?start_param={args}"

    keyboard = InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="Відкрити GymBot 💪", web_app=WebAppInfo(url=url_with_params))]
        ]
    )

    if is_new_user:
        welcome_text = (
            f"Вітаю, {safe_first_name}! 👋\n\n"
            f"💪 Радий бачити тебе у <b>GymBot</b>! Ти тут вперше, і це чудовий початок твоєї нової фітнес-історії.\n\n"
            f"Я допоможу тобі планувати тренування, відстежувати прогрес та працювати з тренером.\n"
            f"Тисни кнопку нижче, щоб відкрити застосунок!"
        )
    else:
        welcome_text = (
            f"Радий знову бачити тебе, {safe_first_name}! 🏋️‍♂️🔥\n\n"
            f"Тисни кнопку нижче і до справи!"
        )

    await message.answer(welcome_text, reply_markup=keyboard, parse_mode="HTML")


@dp.callback_query(F.data.startswith("accept_all:") | F.data.startswith("accept_future:"))
async def accept_coach(callback: CallbackQuery):
    prefix, code = callback.data.split(":", 1)
    view_full_history = prefix == "accept_all"

    try:
        res = await _call_backend(
            "/api/internal/bot/accept-coach",
            {
                "tg_id": callback.from_user.id,
                "code": code,
                "view_full_history": view_full_history,
            },
        )
    except Exception as exc:
        print(f"[BOT] Помилка підтвердження тренера: {exc}")
        await callback.answer("Помилка сервера. Спробуйте ще раз.", show_alert=True)
        return

    if res.get("status") != "ok":
        await callback.message.edit_text(
            res.get("reason") or "Запрошення недійсне або вже використане."
        )
        await callback.answer()
        return

    safe_trainer_name = html.escape(res.get("trainer_name") or "Тренер")
    scope_note = (
        "повний доступ до історії"
        if view_full_history
        else "доступ лише до тренувань від сьогодні"
    )
    await callback.message.edit_text(
        f"✅ Ви прийняли запит. Тепер <b>{safe_trainer_name}</b> ваш тренер ({scope_note})!",
        parse_mode="HTML",
    )
    await callback.answer()


@dp.callback_query(F.data.startswith("decline_coach"))
async def decline_coach(callback: CallbackQuery):
    await callback.message.edit_text("Ви відхилили запит від тренера.")
    await callback.answer()


async def main():
    print("[BOT] Telegram чат-бот успішно запущено...")
    await dp.start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
