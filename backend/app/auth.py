import hashlib
import hmac
import json
import time
from typing import Optional
from urllib.parse import unquote

from fastapi import Depends, Header, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.config import settings
from app.database import get_db
from app.models import User

security = HTTPBearer(auto_error=False)


def verify_telegram_init_data(init_data: str) -> dict:
    """
    Строга офіційна валідація Telegram initData.
    Обчислює HMAC-SHA256 на основі BOT_TOKEN, перевіряє підпис та auth_date.
    """
    if not init_data or init_data == "undefined":
        raise HTTPException(status_code=401, detail="Missing or undefined initData")

    try:
        pairs = init_data.split("&")
        parsed_data: dict[str, str] = {}
        for pair in pairs:
            if "=" in pair:
                k, v = pair.split("=", 1)
                parsed_data[k] = v
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid initData format")

    if "hash" not in parsed_data:
        raise HTTPException(status_code=401, detail="Missing hash in initData")

    tg_hash = parsed_data.pop("hash")

    data_check_string = "\n".join(f"{k}={unquote(v)}" for k, v in sorted(parsed_data.items()))
    secret_key = hmac.new(b"WebAppData", settings.BOT_TOKEN.encode(), hashlib.sha256).digest()
    calculated_hash = hmac.new(secret_key, data_check_string.encode(), hashlib.sha256).hexdigest()

    if not hmac.compare_digest(calculated_hash, tg_hash):
        data_check_string_raw = "\n".join(f"{k}={v}" for k, v in sorted(parsed_data.items()))
        calculated_hash_raw = hmac.new(secret_key, data_check_string_raw.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(calculated_hash_raw, tg_hash):
            raise HTTPException(status_code=401, detail="Invalid Telegram signature (Data compromised)")

    # Перевірка свіжості initData (якщо увімкнена)
    if settings.INIT_DATA_MAX_AGE_SECONDS > 0:
        auth_date_raw = parsed_data.get("auth_date")
        if auth_date_raw and auth_date_raw.isdigit():
            age = int(time.time()) - int(auth_date_raw)
            if age > settings.INIT_DATA_MAX_AGE_SECONDS:
                raise HTTPException(status_code=401, detail="Telegram initData expired")

    user_encoded = parsed_data.get("user")
    if not user_encoded:
        raise HTTPException(status_code=400, detail="User parameter missing in initData")

    return json.loads(unquote(user_encoded))


async def _get_or_create_dev_user(role_key: str, db: AsyncSession) -> User:
    """Повертає тестового користувача для локального браузерного тестування при DEV_AUTH_BYPASS=True."""
    default_admin_tg_id = next(iter(sorted(settings.admin_tg_ids)), 572430509)
    roles = {
        "athlete": (900001, "dev_athlete", "Тестовий Атлет", False),
        "trainer": (900002, "dev_trainer", "Тестовий Тренер", True),
        "admin": (default_admin_tg_id, "dev_admin", "Тестовий Адмін", True),
    }
    if role_key not in roles:
        raise HTTPException(status_code=401, detail="Unknown dev role")

    tg_id, username, full_name, is_trainer = roles[role_key]
    result = await db.execute(select(User).where(User.tg_id == tg_id))
    user = result.scalar_one_or_none()
    if not user:
        user = User(
            tg_id=tg_id,
            username=username,
            full_name=full_name,
            is_trainer=is_trainer,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
    elif is_trainer and not user.is_trainer:
        user.is_trainer = True
        await db.commit()
        await db.refresh(user)
    return user


async def get_or_create_user_from_init_data(init_data: str, db: AsyncSession) -> User:
    """Валідує initData та повертає (або створює) користувача в БД."""
    if settings.DEV_AUTH_BYPASS and init_data and init_data.startswith("dev:"):
        role_key = init_data.split(":", 1)[1].strip().lower()
        return await _get_or_create_dev_user(role_key, db)

    tg_user = verify_telegram_init_data(init_data)
    tg_id = tg_user.get("id")
    if not tg_id:
        raise HTTPException(status_code=400, detail="Telegram ID missing")

    result = await db.execute(select(User).where(User.tg_id == tg_id))
    user = result.scalar_one_or_none()

    if not user:
        full_name = f"{tg_user.get('first_name', '')} {tg_user.get('last_name', '')}".strip() or None
        user = User(
            tg_id=tg_id,
            username=tg_user.get("username"),
            full_name=full_name,
            is_trainer=False,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
    return user


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Головна залежність для захисту HTTP-ендпоінтів."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(status_code=401, detail="Not authenticated (Empty credentials)")
    return await get_or_create_user_from_init_data(credentials.credentials, db)


async def verify_internal_secret(x_internal_secret: Optional[str] = Header(None)) -> None:
    """Захищає внутрішні ендпоінти між ботом і бекендом."""
    if not x_internal_secret or not hmac.compare_digest(x_internal_secret, settings.INTERNAL_API_SECRET):
        raise HTTPException(status_code=403, detail="Forbidden internal call")
