from fastapi.testclient import TestClient

from app.db.mongo import mongo_manager
from app.db.redis_client import redis_manager
from app.main import app


def _mock_lifecycle(monkeypatch, mongo_ok: bool = True, redis_ok: bool = True) -> None:
    async def noop():
        return None

    async def ping_mongo() -> bool:
        return mongo_ok

    async def ping_redis() -> bool:
        return redis_ok

    monkeypatch.setattr(mongo_manager, "connect", noop)
    monkeypatch.setattr(mongo_manager, "ensure_indexes", noop)
    monkeypatch.setattr(mongo_manager, "close", noop)
    monkeypatch.setattr(mongo_manager, "ping", ping_mongo)

    monkeypatch.setattr(redis_manager, "connect", noop)
    monkeypatch.setattr(redis_manager, "close", noop)
    monkeypatch.setattr(redis_manager, "ping", ping_redis)


def test_health_endpoint_healthy(monkeypatch):
    _mock_lifecycle(monkeypatch, mongo_ok=True, redis_ok=True)

    with TestClient(app) as client:
        res = client.get("/api/health")

    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "healthy"
    assert body["mongodb"] == "connected"
    assert body["redis"] == "connected"
    assert "groq_configured" in body
    assert "tavily_configured" in body
    assert "embedding_provider" in body


def test_health_endpoint_degraded(monkeypatch):
    _mock_lifecycle(monkeypatch, mongo_ok=False, redis_ok=True)

    with TestClient(app) as client:
        res = client.get("/api/health")

    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "degraded"
    assert body["mongodb"] == "disconnected"
    assert body["redis"] == "connected"
