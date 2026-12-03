import hashlib
import json
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Union

import redis.asyncio as aioredis
from redis.exceptions import RedisError

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class RedisManager:
    """Async Redis helper for query response caching and ingestion job status."""

    def __init__(self) -> None:
        self._client: Optional[aioredis.Redis] = None
        self._memory_jobs: Dict[str, Dict[str, Any]] = {}

    async def connect(self) -> aioredis.Redis:
        if self._client is None:
            settings = get_settings()
            self._client = aioredis.from_url(
                settings.redis_url,
                encoding="utf-8",
                decode_responses=True,
            )
        return self._client

    async def close(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    async def ping(self) -> bool:
        try:
            client = await self.connect()
            return bool(await client.ping())
        except RedisError as exc:
            logger.warning("Redis ping failed: %s", exc)
            return False

    @staticmethod
    def build_cache_key(
        query: str,
        source_filter: Optional[Union[str, List[str]]] = None,
        user_id: Optional[str] = None,
    ) -> str:
        if isinstance(source_filter, list):
            cleaned = sorted({s.strip() for s in source_filter if s and s.strip()})
            scope = ",".join(cleaned) if cleaned else "all"
        elif isinstance(source_filter, str) and source_filter.strip():
            scope = source_filter.strip()
        else:
            scope = "all"
        owner = user_id or "guest"
        normalized = f"{owner}::{query.strip().lower()}::{scope}"
        digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
        return f"opsgraph:cache:{owner}:{digest}"

    async def get_cached_response(
        self,
        query: str,
        source_filter: Optional[Union[str, List[str]]] = None,
        user_id: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        try:
            client = await self.connect()
            key = self.build_cache_key(query, source_filter, user_id=user_id)
            raw = await client.get(key)
            if raw:
                return json.loads(raw)
        except RedisError as exc:
            logger.warning("Redis cache get failed: %s", exc)
        return None

    async def set_cached_response(
        self,
        query: str,
        payload: Dict[str, Any],
        source_filter: Optional[Union[str, List[str]]] = None,
        user_id: Optional[str] = None,
    ) -> None:
        try:
            settings = get_settings()
            client = await self.connect()
            key = self.build_cache_key(query, source_filter, user_id=user_id)
            await client.setex(key, settings.cache_ttl_seconds, json.dumps(payload))
        except RedisError as exc:
            logger.warning("Redis cache set failed: %s", exc)

    async def invalidate_user_cache(self, user_id: str) -> None:
        """Delete cached chat responses for a user after document deletion."""
        if not user_id:
            return
        try:
            client = await self.connect()
            keys = [k async for k in client.scan_iter(match=f"opsgraph:cache:{user_id}:*")]
            if keys:
                await client.delete(*keys)
        except RedisError as exc:
            logger.warning("Redis cache invalidation failed: %s", exc)

    async def set_job_status(self, job_id: str, data: Dict[str, Any]) -> None:
        payload = {**data, "updated_at": datetime.now(timezone.utc).isoformat()}
        self._memory_jobs[job_id] = payload
        try:
            client = await self.connect()
            await client.setex(f"opsgraph:job:{job_id}", 86400, json.dumps(payload))
        except RedisError as exc:
            logger.warning("Redis unavailable for job status (using in-memory fallback): %s", exc)

    async def get_job_status(self, job_id: str) -> Optional[Dict[str, Any]]:
        try:
            client = await self.connect()
            raw = await client.get(f"opsgraph:job:{job_id}")
            if raw:
                return json.loads(raw)
        except RedisError as exc:
            logger.warning("Redis unavailable for job lookup (using in-memory fallback): %s", exc)
        return self._memory_jobs.get(job_id)


redis_manager = RedisManager()

