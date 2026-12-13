from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import threading
import time

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker

from app.ai_provider import AIProviderError
from app.config import APP_TZ, get_settings
from app.database import Base, get_db
from app.main import app
from app.models import DailyCounter
from app.rate_limit import GLOBAL_AI_COUNTER_KEY, SIGNUP_COUNTER_KEY, user_ai_counter_key


def _auth_headers(client: TestClient, email: str, password: str = "password123") -> tuple[dict[str, str], int]:
    reg = client.post("/auth/register", json={"email": email, "password": password, "confirm_adult": True})
    assert reg.status_code == 201, reg.text
    user_id = reg.json()["id"]
    login = client.post("/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200, login.text
    return {"Authorization": f"Bearer {login.json()['access_token']}"}, user_id


def test_delete_and_reregister_cannot_bypass_signup_or_global_ai_caps(client, db_session, monkeypatch):
    monkeypatch.setenv("MAX_NEW_USERS_PER_DAY", "2")
    monkeypatch.setenv("GLOBAL_DAILY_AI_LIMIT", "2")
    get_settings.cache_clear()

    def _fake_extract(**_kwargs):
        return [
            {
                "title": "Homework",
                "due_date": "2026-12-20",
                "due_time": None,
                "category": "student",
                "priority": "medium",
                "confidence": 0.9,
                "source_snippet": "Dec 20",
            }
        ]

    monkeypatch.setattr("app.routers.extract.extract_deadlines", _fake_extract)

    try:
        headers1, user1_id = _auth_headers(client, "u1@example.com")
        assert client.post("/extract", json={"text": "Homework due Dec 20"}, headers=headers1).status_code == 200
        assert client.get("/usage", headers=headers1).json()["used"] == 1

        # Delete account 1: per-user counter must be deleted, global & signup must survive.
        del_res = client.request("DELETE", "/account", json={"password": "password123"}, headers=headers1)
        assert del_res.status_code == 204

        today_local = datetime.now(APP_TZ).date()
        assert db_session.scalar(
            select(DailyCounter.count).where(
                DailyCounter.day == today_local,
                DailyCounter.key == user_ai_counter_key(user1_id),
            )
        ) is None
        assert db_session.scalar(
            select(DailyCounter.count).where(
                DailyCounter.day == today_local,
                DailyCounter.key == GLOBAL_AI_COUNTER_KEY,
            )
        ) == 1
        assert db_session.scalar(
            select(DailyCounter.count).where(
                DailyCounter.day == today_local,
                DailyCounter.key == SIGNUP_COUNTER_KEY,
            )
        ) == 1

        # Re-registering uses the 2nd and final signup slot.
        headers2, _user2_id = _auth_headers(client, "u1@example.com")
        # 3rd signup is blocked even though u1 deleted their first account.
        blocked_reg = client.post("/auth/register", json={"email": "u3@example.com", "password": "password123", "confirm_adult": True})
        assert blocked_reg.status_code == 429

        # Global AI cap is 2: 1st was used before deletion, so only 1 more is allowed.
        assert client.post("/extract", json={"text": "Homework due Dec 20"}, headers=headers2).status_code == 200
        assert client.post("/extract", json={"text": "Homework due Dec 20"}, headers=headers2).status_code == 429
    finally:
        get_settings.cache_clear()


def test_failed_ai_counts_and_empty_summary_uses_no_slot(client, monkeypatch):
    monkeypatch.setenv("EXTRACTION_DAILY_LIMIT", "2")
    get_settings.cache_clear()

    def _boom(**_kwargs):
        raise AIProviderError("upstream error")

    monkeypatch.setattr("app.routers.extract.extract_deadlines", _boom)

    try:
        headers, _ = _auth_headers(client, "fail@example.com")

        # Empty summary uses no slot.
        sum_res = client.post("/summary", headers=headers)
        assert sum_res.status_code == 200
        assert client.get("/usage", headers=headers).json()["used"] == 0

        # Failed AI call still consumes a slot.
        ext_res = client.post("/extract", json={"text": "Something"}, headers=headers)
        assert ext_res.status_code == 503
        assert client.get("/usage", headers=headers).json()["used"] == 1
    finally:
        get_settings.cache_clear()


def test_user_limit_failure_does_not_reserve_global_slot(client, db_session, monkeypatch):
    monkeypatch.setenv("EXTRACTION_DAILY_LIMIT", "1")
    monkeypatch.setenv("GLOBAL_DAILY_AI_LIMIT", "10")
    get_settings.cache_clear()

    monkeypatch.setattr("app.routers.extract.extract_deadlines", lambda **_k: [])

    try:
        headers, _ = _auth_headers(client, "rollback@example.com")
        assert client.post("/extract", json={"text": "One"}, headers=headers).status_code == 200
        assert client.post("/extract", json={"text": "Two"}, headers=headers).status_code == 429

        today_local = datetime.now(APP_TZ).date()
        global_count = db_session.scalar(
            select(DailyCounter.count).where(
                DailyCounter.day == today_local,
                DailyCounter.key == GLOBAL_AI_COUNTER_KEY,
            )
        )
        assert global_count == 1
    finally:
        get_settings.cache_clear()


def test_concurrent_extract_requests_cannot_bypass_limit(tmp_path, monkeypatch):
    db_file = tmp_path / "concurrent.db"
    conc_engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False, "timeout": 10},
        future=True,
    )

    @event.listens_for(conc_engine, "connect")
    def _sqlite_pragmas(dbapi_connection, _rec) -> None:
        cur = dbapi_connection.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.execute("PRAGMA busy_timeout=5000")
        cur.close()

    ConcSession = sessionmaker(bind=conc_engine, autocommit=False, autoflush=False, expire_on_commit=False)
    Base.metadata.create_all(bind=conc_engine)

    def _override_get_db():
        s = ConcSession()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _override_get_db
    monkeypatch.setenv("EXTRACTION_DAILY_LIMIT", "2")
    monkeypatch.setenv("GLOBAL_DAILY_AI_LIMIT", "10")
    get_settings.cache_clear()

    def _slow_extract(**_kwargs):
        time.sleep(0.05)
        return []

    monkeypatch.setattr("app.routers.extract.extract_deadlines", _slow_extract)

    try:
        with TestClient(app) as c:
            headers, _ = _auth_headers(c, "conc@example.com")
            barrier = threading.Barrier(5)

            def _worker():
                with TestClient(app) as tc:
                    barrier.wait()
                    return tc.post("/extract", json={"text": "Test"}, headers=headers).status_code

            with ThreadPoolExecutor(max_workers=5) as pool:
                statuses = list(pool.map(lambda _: _worker(), range(5)))

            assert statuses.count(200) == 2
            assert statuses.count(429) == 3
            assert c.get("/usage", headers=headers).json()["used"] == 2
    finally:
        app.dependency_overrides.clear()
        get_settings.cache_clear()
        Base.metadata.drop_all(bind=conc_engine)
        conc_engine.dispose()
