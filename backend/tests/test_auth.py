from datetime import datetime, timedelta, timezone
import time
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select, text
from sqlalchemy.orm import Session

from app.auth import create_access_token
from app.config import Settings, get_settings
from app.models import Deadline, ExtractionLog, User


def test_missing_secret_key_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("SECRET_KEY", raising=False)
    monkeypatch.setattr(Settings, "model_config", {"env_file": None, "extra": "ignore"})
    get_settings.cache_clear()
    try:
        with pytest.raises(RuntimeError, match="SECRET_KEY"):
            get_settings()
    finally:
        get_settings.cache_clear()


def test_register_requires_confirm_adult(client: TestClient) -> None:
    missing = client.post(
        "/auth/register",
        json={"email": "missing@example.com", "password": "strongpassword123"},
    )
    assert missing.status_code == 422

    false_val = client.post(
        "/auth/register",
        json={"email": "minor@example.com", "password": "strongpassword123", "confirm_adult": False},
    )
    assert false_val.status_code == 422

    true_val = client.post(
        "/auth/register",
        json={"email": "adult@example.com", "password": "strongpassword123", "confirm_adult": True},
    )
    assert true_val.status_code == 201
    assert "confirm_adult" not in true_val.json()


def test_register_success_normalizes_email_and_hides_password_hash(client: TestClient) -> None:
    response = client.post(
        "/auth/register",
        json={"email": "  Alice.Example@Example.COM  ", "password": "strongpassword123", "confirm_adult": True},
    )
    assert response.status_code == 201
    data = response.json()
    assert data["email"] == "alice.example@example.com"
    assert "password_hash" not in data
    assert "password" not in data
    assert "id" in data
    assert "created_at" in data


def test_register_duplicate_email_case_insensitive(client: TestClient) -> None:
    first = client.post(
        "/auth/register",
        json={"email": "user@example.com", "password": "strongpassword123", "confirm_adult": True},
    )
    assert first.status_code == 201

    second = client.post(
        "/auth/register",
        json={"email": "USER@example.com ", "password": "anotherpassword123", "confirm_adult": True},
    )
    assert second.status_code == 409


def test_register_invalid_email_rejected(client: TestClient) -> None:
    response = client.post(
        "/auth/register",
        json={"email": "not-an-email", "password": "strongpassword123", "confirm_adult": True},
    )
    assert response.status_code == 422


def test_register_password_too_short_rejected(client: TestClient) -> None:
    response = client.post(
        "/auth/register",
        json={"email": "short@example.com", "password": "short7", "confirm_adult": True},
    )
    assert response.status_code == 422


def test_register_password_over_72_bytes_rejected(client: TestClient) -> None:
    ascii_long = "a" * 73
    resp_ascii = client.post(
        "/auth/register",
        json={"email": "long1@example.com", "password": ascii_long, "confirm_adult": True},
    )
    assert resp_ascii.status_code == 422
    assert "72 bytes" in resp_ascii.text

    # 25 four-byte characters = 100 bytes (> 72 bytes even though len == 25)
    utf8_long = "\U0001f600" * 25
    resp_utf8 = client.post(
        "/auth/register",
        json={"email": "long2@example.com", "password": utf8_long, "confirm_adult": True},
    )
    assert resp_utf8.status_code == 422
    assert "72 bytes" in resp_utf8.text


def test_login_success_and_me_protected_route(client: TestClient) -> None:
    reg = client.post(
        "/auth/register",
        json={"email": "bob@example.com", "password": "securepassword1", "confirm_adult": True},
    )
    assert reg.status_code == 201

    login_resp = client.post(
        "/auth/login",
        json={"email": "  BOB@Example.com ", "password": "securepassword1"},
    )
    assert login_resp.status_code == 200
    token_data = login_resp.json()
    assert token_data["token_type"] == "bearer"
    assert "access_token" in token_data
    assert "password_hash" not in token_data

    me_resp = client.get(
        "/auth/me",
        headers={"Authorization": f"Bearer {token_data['access_token']}"},
    )
    assert me_resp.status_code == 200
    me_data = me_resp.json()
    assert me_data["email"] == "bob@example.com"
    assert "password_hash" not in me_data


def test_login_unknown_email_and_wrong_password_return_same_401(client: TestClient) -> None:
    client.post(
        "/auth/register",
        json={"email": "known@example.com", "password": "correctpassword", "confirm_adult": True},
    )

    unknown_resp = client.post(
        "/auth/login",
        json={"email": "unknown@example.com", "password": "correctpassword"},
    )
    wrong_pw_resp = client.post(
        "/auth/login",
        json={"email": "known@example.com", "password": "wrongpassword"},
    )

    assert unknown_resp.status_code == 401
    assert wrong_pw_resp.status_code == 401
    assert unknown_resp.json()["detail"] == wrong_pw_resp.json()["detail"]


def test_protected_route_rejects_missing_invalid_and_expired_tokens(
    client: TestClient,
    db_session: Session,
) -> None:
    # Missing token
    assert client.get("/auth/me").status_code == 401

    # Invalid token
    assert (
        client.get("/auth/me", headers={"Authorization": "Bearer not-a-valid-jwt"}).status_code
        == 401
    )

    # Expired token (very short expiry)
    reg = client.post(
        "/auth/register",
        json={"email": "expiry@example.com", "password": "securepassword1", "confirm_adult": True},
    )
    user_id = reg.json()["id"]
    short_token = create_access_token(user_id=user_id, expires_delta=timedelta(milliseconds=10))
    time.sleep(0.05)
    expired_resp = client.get("/auth/me", headers={"Authorization": f"Bearer {short_token}"})
    assert expired_resp.status_code == 401


def test_deleting_user_cascades_to_deadlines_and_extraction_log(db_session: Session) -> None:
    user = User(email="cascade@example.com", password_hash="hashed")
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)

    deadline = Deadline(
        user_id=user.id,
        title="Submit lab report",
        due_at=datetime.now(timezone.utc) + timedelta(days=2),
        category="student",
        priority="high",
        status="open",
    )
    log = ExtractionLog(
        user_id=user.id,
        input_length=120,
        items_returned=1,
        success=True,
        latency_ms=250,
    )
    db_session.add_all([deadline, log])
    db_session.commit()

    # Delete via raw SQL to verify SQLite PRAGMA foreign_keys=ON ON DELETE CASCADE works at DB level.
    db_session.execute(text("DELETE FROM users WHERE id = :uid"), {"uid": user.id})
    db_session.commit()

    remaining_deadlines = db_session.scalars(
        select(Deadline).where(Deadline.user_id == user.id)
    ).all()
    remaining_logs = db_session.scalars(
        select(ExtractionLog).where(ExtractionLog.user_id == user.id)
    ).all()

    assert remaining_deadlines == []
    assert remaining_logs == []


def test_extraction_log_has_no_text_column(db_session: Session) -> None:
    inspector = inspect(db_session.get_bind())
    columns = {col["name"] for col in inspector.get_columns("extraction_log")}
    expected = {"id", "user_id", "input_length", "items_returned", "success", "latency_ms", "created_at"}
    assert columns == expected
    assert not any("text" in name or "message" in name or "raw" in name for name in columns)


def test_register_daily_new_user_cap_429(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from datetime import time as dt_time
    from app.config import APP_TZ

    monkeypatch.setattr(get_settings(), "MAX_NEW_USERS_PER_DAY", 2)

    now_local = datetime.now(APP_TZ)
    day_start_utc = datetime.combine(now_local.date(), dt_time.min, tzinfo=APP_TZ).astimezone(
        timezone.utc
    )

    # Yesterday's user must not count toward today's cap
    db_session.add(
        User(
            email="yesterday@example.com",
            password_hash="hashed",
            created_at=day_start_utc - timedelta(minutes=5),
        )
    )
    db_session.commit()

    r1 = client.post("/auth/register", json={"email": "u1@example.com", "password": "strongpassword1", "confirm_adult": True})
    r2 = client.post("/auth/register", json={"email": "u2@example.com", "password": "strongpassword1", "confirm_adult": True})
    r3 = client.post("/auth/register", json={"email": "u3@example.com", "password": "strongpassword1", "confirm_adult": True})

    assert r1.status_code == 201
    assert r2.status_code == 201
    assert r3.status_code == 429
    assert r3.json()["detail"] == "New sign-ups are paused for today, please try again tomorrow"
