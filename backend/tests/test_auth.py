from fastapi.testclient import TestClient

from app.core.auth import create_access_token, decode_access_token, hash_password, verify_password
from app.db.mongo import mongo_manager
from app.main import app


def test_password_hashing_and_verification():
    hashed = hash_password("super-secret-123")
    assert hashed.startswith("scrypt$")
    assert verify_password("super-secret-123", hashed) is True
    assert verify_password("wrong-password", hashed) is False


def test_jwt_roundtrip():
    token = create_access_token("uid-42", "alice@example.com", "Alice")
    payload = decode_access_token(token)
    assert payload["sub"] == "uid-42"
    assert payload["email"] == "alice@example.com"
    assert payload["name"] == "Alice"


def test_register_login_and_me(monkeypatch):
    users_by_email = {}

    async def fake_connect():
        return None

    async def fake_create_user(email: str, password_hash: str, name: str = ""):
        norm = email.strip().lower()
        if norm in users_by_email:
            return None
        user = {
            "id": f"u-{len(users_by_email) + 1}",
            "email": norm,
            "name": name or norm.split("@")[0],
            "password_hash": password_hash,
        }
        users_by_email[norm] = user
        return {"id": user["id"], "email": user["email"], "name": user["name"]}

    async def fake_get_user_by_email(email: str):
        return users_by_email.get(email.strip().lower())

    monkeypatch.setattr(mongo_manager, "connect", fake_connect)
    monkeypatch.setattr(mongo_manager, "create_user", fake_create_user)
    monkeypatch.setattr(mongo_manager, "get_user_by_email", fake_get_user_by_email)

    client = TestClient(app)

    # Register
    reg_res = client.post(
        "/api/auth/register",
        json={"email": "Alice@Example.com", "password": "password123", "name": "Alice"},
    )
    assert reg_res.status_code == 200
    reg_body = reg_res.json()
    assert reg_body["user"]["email"] == "alice@example.com"
    assert reg_body["access_token"]

    # Duplicate register fails with 409
    dup_res = client.post(
        "/api/auth/register",
        json={"email": "alice@example.com", "password": "password123"},
    )
    assert dup_res.status_code == 409

    # Login with wrong password fails with 401
    bad_login = client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "nope"},
    )
    assert bad_login.status_code == 401

    # Login succeeds
    login_res = client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "password123"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]

    # /api/auth/me requires valid token
    assert client.get("/api/auth/me").status_code == 401
    me_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_res.status_code == 200
    assert me_res.json()["email"] == "alice@example.com"


def test_ingest_requires_auth():
    client = TestClient(app)
    res = client.post(
        "/api/ingest",
        files={"file": ("notes.txt", b"hello world", "text/plain")},
    )
    assert res.status_code == 401
