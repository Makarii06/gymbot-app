import asyncio
from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from app.auth import get_or_create_user_from_init_data
from app.database import AsyncSessionLocal
from app.services.realtime import session_broadcaster
from app.services.sessions import get_session_with_access

router = APIRouter(tags=["WebSockets"])


@router.websocket("/api/ws/sessions/{session_id}")
async def session_realtime_ws(
    websocket: WebSocket,
    session_id: int,
    init_data: str = Query(...),
):
    """
    Live-синхронізація активної сесії між учнем та тренером через Redis Pub/Sub.
    """
    try:
        async with AsyncSessionLocal() as db:
            user = await get_or_create_user_from_init_data(init_data, db)
            await get_session_with_access(db, session_id, user)
    except Exception:
        await websocket.close(code=1008)
        return

    await websocket.accept()
    await websocket.send_json({"type": "connected", "session_id": session_id, "user_id": user.id})

    async def forward_events():
        async for event in session_broadcaster.subscribe(session_id):
            await websocket.send_json(event)

    forward_task = asyncio.create_task(forward_events())
    try:
        while True:
            # Очікуємо ping або закриття з'єднання від клієнта
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        forward_task.cancel()
        try:
            await forward_task
        except asyncio.CancelledError:
            pass
