import asyncio
import json
from typing import Any, AsyncIterator, Optional

import redis.asyncio as aioredis

from app.config import settings


class CacheService:
    """Асинхронний Redis-кеш з безпечним fallback без падіння при недоступності Redis."""

    def __init__(self, redis_url: str | None = None):
        self.redis_url = redis_url or settings.REDIS_URL
        self._client: Optional[aioredis.Redis] = None
        self._disabled = False

    async def _get_client(self) -> Optional[aioredis.Redis]:
        if self._disabled:
            return None
        if self._client is None:
            try:
                client = aioredis.from_url(
                    self.redis_url,
                    encoding="utf-8",
                    decode_responses=True,
                    socket_connect_timeout=1.0,
                    socket_timeout=1.5,
                )
                await client.ping()
                self._client = client
            except Exception:
                self._client = None
                return None
        return self._client

    async def get_json(self, key: str) -> Any | None:
        client = await self._get_client()
        if not client:
            return None
        try:
            raw = await client.get(key)
            return json.loads(raw) if raw is not None else None
        except Exception:
            return None

    async def set_json(self, key: str, value: Any, ttl_seconds: int = 3600) -> None:
        client = await self._get_client()
        if not client:
            return
        try:
            await client.set(key, json.dumps(value, default=str), ex=ttl_seconds)
        except Exception:
            pass

    async def delete(self, *keys: str) -> None:
        client = await self._get_client()
        if not client or not keys:
            return
        try:
            await client.delete(*keys)
        except Exception:
            pass

    async def close(self) -> None:
        if self._client is not None:
            try:
                await self._client.aclose()
            except Exception:
                pass
            self._client = None


class SessionBroadcaster:
    """
    Pub/Sub шина подій активних тренувальних сесій.
    Використовує Redis Pub/Sub у проді/Docker та локальні asyncio.Queue у якості fallback.
    """

    def __init__(self, redis_url: str | None = None):
        self.redis_url = redis_url or settings.REDIS_URL
        self._pub_client: Optional[aioredis.Redis] = None
        self._local_subscribers: dict[int, set[asyncio.Queue[dict]]] = {}

    async def _get_pub_client(self) -> Optional[aioredis.Redis]:
        if self._pub_client is not None:
            return self._pub_client
        try:
            client = aioredis.from_url(
                self.redis_url,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=1.0,
                socket_timeout=1.5,
            )
            await client.ping()
            self._pub_client = client
            return client
        except Exception:
            return None

    @staticmethod
    def _channel(session_id: int) -> str:
        return f"session:{session_id}"

    async def publish(self, session_id: int, event_type: str, actor_id: int) -> None:
        payload = {
            "type": event_type,
            "session_id": session_id,
            "actor_id": actor_id,
        }
        client = await self._get_pub_client()
        if client:
            try:
                await client.publish(self._channel(session_id), json.dumps(payload))
                return
            except Exception:
                self._pub_client = None

        # Fallback на in-memory черги (для тестів або локального запуску без Redis)
        for q in list(self._local_subscribers.get(session_id, ())):
            await q.put(payload)

    async def subscribe(self, session_id: int) -> AsyncIterator[dict]:
        client = await self._get_pub_client()
        if client:
            sub_client = aioredis.from_url(
                self.redis_url,
                encoding="utf-8",
                decode_responses=True,
            )
            pubsub = sub_client.pubsub()
            await pubsub.subscribe(self._channel(session_id))
            try:
                while True:
                    msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
                    if msg and msg.get("data"):
                        try:
                            yield json.loads(msg["data"])
                        except Exception:
                            pass
                    await asyncio.sleep(0.05)
            finally:
                try:
                    await pubsub.unsubscribe(self._channel(session_id))
                    await pubsub.aclose()
                    await sub_client.aclose()
                except Exception:
                    pass
        else:
            q: asyncio.Queue[dict] = asyncio.Queue()
            subs = self._local_subscribers.setdefault(session_id, set())
            subs.add(q)
            try:
                while True:
                    payload = await q.get()
                    yield payload
            finally:
                subs.discard(q)
                if not subs:
                    self._local_subscribers.pop(session_id, None)

    async def close(self) -> None:
        if self._pub_client is not None:
            try:
                await self._pub_client.aclose()
            except Exception:
                pass
            self._pub_client = None


cache_service = CacheService()
session_broadcaster = SessionBroadcaster()
