import os
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.ai import router as ai_router
from app.api.coaching import router as coaching_router
from app.api.exercises import CACHE_KEY_MUSCLE_GROUPS, router as exercises_router
from app.api.internal import router as internal_router
from app.api.measurements import router as measurements_router
from app.api.programs import router as programs_router
from app.api.sessions import router as sessions_router
from app.api.stats import router as stats_router
from app.api.tags import router as tags_router
from app.api.workout_days import router as workout_days_router
from app.api.ws import router as ws_router
from app.auth import get_current_user
from app.config import settings
from app.database import AsyncSessionLocal, get_db
from app.models import User
from app.services.exercises import seed_muscle_groups
from app.services.realtime import cache_service, session_broadcaster


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        async with AsyncSessionLocal() as db:
            await seed_muscle_groups(db)
        await cache_service.delete(CACHE_KEY_MUSCLE_GROUPS)
        await cache_service.delete("muscle_groups:all")
    except Exception as exc:
        print(f"[STARTUP] Попередження при seed груп м'язів: {exc}")

    yield

    await cache_service.close()
    await session_broadcaster.close()


app = FastAPI(title="GymBot API", version="1.0.0", lifespan=lifespan)

os.makedirs(settings.MEDIA_DIR, exist_ok=True)
app.mount("/media", StaticFiles(directory=settings.MEDIA_DIR), name="media")


@app.get("/")
async def root():
    return {"status": "ok", "message": "Welcome to GymBot API v1.0"}


@app.get("/api/db-test")
async def test_db_connection(db: AsyncSession = Depends(get_db)):
    try:
        await db.execute(text("SELECT 1"))
        return {"status": "success", "database": "connected successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/users/me")
async def get_my_profile(current_user: User = Depends(get_current_user)):
    return {
        "id": current_user.id,
        "tg_id": current_user.tg_id,
        "username": current_user.username,
        "full_name": current_user.full_name,
        "is_trainer": current_user.is_trainer,
        "is_admin": current_user.tg_id in settings.admin_tg_ids,
        "created_at": current_user.created_at,
    }


app.include_router(exercises_router)
app.include_router(workout_days_router)
app.include_router(programs_router)
app.include_router(tags_router)
app.include_router(sessions_router)
app.include_router(stats_router)
app.include_router(coaching_router)
app.include_router(measurements_router)
app.include_router(internal_router)
app.include_router(ws_router)
app.include_router(ai_router)
