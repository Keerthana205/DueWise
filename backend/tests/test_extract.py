from datetime import date, datetime, time, timedelta, timezone
import json
import logging
from zoneinfo import ZoneInfo
import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import ai_provider
from app.ai_provider import GeminiProvider
from app.models import DailyCounter, Deadline, ExtractionLog
from app.rate_limit import GLOBAL_AI_COUNTER_KEY, user_ai_counter_key

KOLKATA_TZ = ZoneInfo("Asia/Kolkata")


def _register_and_login(client: TestClient, email: str = "extract@example.com") -> dict[str, str]:
    reg = client.post(
        "/auth/register",
        json={"email": email, "password": "strongpassword123", "confirm_adult": True},
    )
    assert reg.status_code == 201
    login = client.post(
        "/auth/login",
        json={"email": email, "password": "strongpassword123"},
    )
    assert login.status_code == 200
    token = login.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


class StubProvider:
    def __init__(self, responses: list[str | Exception]) -> None:
        self.responses = list(responses)
        self.calls: list[dict] = []

    def extract_raw(self, text: str, today: date, timezone: str, timeout: float) -> str:
        self.calls.append({"text": text, "today": today, "timezone": timezone, "timeout": timeout})
        outcome = self.responses.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def test_extract_unauthenticated_rejected(client: TestClient) -> None:
    resp = client.post("/extract", json={"text": "Assignment due tomorrow"})
    assert resp.status_code == 401


def test_extract_text_over_2000_chars_rejected(client: TestClient) -> None:
    headers = _register_and_login(client)
    resp = client.post("/extract", json={"text": "x" * 2001}, headers=headers)
    assert resp.status_code == 422


def test_extract_valid_result_does_not_save_deadlines_and_logs_attempt(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = _register_and_login(client)
    today_kolkata = datetime.now(KOLKATA_TZ).date()
    due = (today_kolkata + timedelta(days=2)).isoformat()

    payload = json.dumps(
        [
            {
                "title": "Submit OS Lab 3",
                "due_date": due,
                "due_time": "17:00",
                "category": "student",
                "priority": "high",
                "confidence": 0.95,
                "source_snippet": "OS Lab 3 due in 2 days at 5pm",
            }
        ]
    )
    stub = StubProvider([payload])
    monkeypatch.setattr(ai_provider, "get_ai_provider", lambda: stub)

    resp = client.post(
        "/extract",
        json={"text": "OS Lab 3 due in 2 days at 5pm"},
        headers=headers,
    )
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["deadlines"]) == 1
    assert data["deadlines"][0]["title"] == "Submit OS Lab 3"
    assert data["deadlines"][0]["due_date"] == due
    assert data["deadlines"][0]["category"] == "student"

    # Nothing saved to deadlines table
    assert db_session.scalars(select(Deadline)).all() == []

    # One extraction_log row written with no text
    logs = db_session.scalars(select(ExtractionLog)).all()
    assert len(logs) == 1
    assert logs[0].input_length == len("OS Lab 3 due in 2 days at 5pm")
    assert logs[0].items_returned == 1
    assert logs[0].success is True
    assert logs[0].latency_ms >= 0


def test_extract_empty_list(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = _register_and_login(client)
    stub = StubProvider(["[]"])
    monkeypatch.setattr(ai_provider, "get_ai_provider", lambda: stub)

    resp = client.post("/extract", json={"text": "Just saying hello!"}, headers=headers)
    assert resp.status_code == 200
    assert resp.json() == {"deadlines": []}

    logs = db_session.scalars(select(ExtractionLog)).all()
    assert len(logs) == 1
    assert logs[0].items_returned == 0
    assert logs[0].success is True


def test_extract_invalid_json_then_successful_retry(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = _register_and_login(client)
    today_kolkata = datetime.now(KOLKATA_TZ).date()
    due = (today_kolkata + timedelta(days=1)).isoformat()

    valid_json = json.dumps(
        [
            {
                "title": "Pay internet bill",
                "due_date": due,
                "due_time": None,
                "category": "subscription",
                "priority": "medium",
                "confidence": 0.88,
                "source_snippet": "Bill due tomorrow",
            }
        ]
    )
    stub = StubProvider(["{not valid json", valid_json])
    monkeypatch.setattr(ai_provider, "get_ai_provider", lambda: stub)

    resp = client.post("/extract", json={"text": "Bill due tomorrow"}, headers=headers)
    assert resp.status_code == 200
    assert len(stub.calls) == 2
    assert len(resp.json()["deadlines"]) == 1


def test_extract_invalid_twice_returns_error_and_logs_failure(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = _register_and_login(client)
    stub = StubProvider(["not-json-1", "not-json-2"])
    monkeypatch.setattr(ai_provider, "get_ai_provider", lambda: stub)

    resp = client.post("/extract", json={"text": "Some secret message"}, headers=headers)
    assert resp.status_code == 502
    assert "Some secret message" not in resp.text
    assert len(stub.calls) == 2

    logs = db_session.scalars(select(ExtractionLog)).all()
    assert len(logs) == 1
    assert logs[0].success is False
    assert logs[0].items_returned == 0


def test_extract_drops_bad_dates_out_of_range_dates_and_caps_at_10_items(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = _register_and_login(client)
    today_kolkata = datetime.now(KOLKATA_TZ).date()
    valid_due = (today_kolkata + timedelta(days=5)).isoformat()
    too_old = (today_kolkata - timedelta(days=31)).isoformat()
    too_far = (today_kolkata + timedelta(days=740)).isoformat()

    items = [
        {
            "title": "Bad date format",
            "due_date": "next Friday",
            "due_time": None,
            "category": "work",
            "priority": "medium",
            "confidence": 0.7,
            "source_snippet": "next Friday",
        },
        {
            "title": "Too old date",
            "due_date": too_old,
            "due_time": None,
            "category": "work",
            "priority": "low",
            "confidence": 0.7,
            "source_snippet": "old",
        },
        {
            "title": "Too far future date",
            "due_date": too_far,
            "due_time": None,
            "category": "work",
            "priority": "low",
            "confidence": 0.7,
            "source_snippet": "far",
        },
    ]
    for i in range(12):
        items.append(
            {
                "title": f"Valid item {i} " + ("x" * 150),
                "due_date": valid_due,
                "due_time": "09:30",
                "category": "work",
                "priority": "medium",
                "confidence": 0.9,
                "source_snippet": f"Snippet {i} " + ("y" * 250),
            }
        )

    stub = StubProvider([json.dumps(items)])
    monkeypatch.setattr(ai_provider, "get_ai_provider", lambda: stub)

    resp = client.post("/extract", json={"text": "Many items"}, headers=headers)
    assert resp.status_code == 200
    deadlines = resp.json()["deadlines"]
    assert len(deadlines) == 10
    assert all(d["title"].startswith("Valid item") for d in deadlines)
    assert all(len(d["title"]) <= 120 for d in deadlines)
    assert all(len(d["source_snippet"]) <= 200 for d in deadlines)


def test_extract_provider_exception_returns_503_and_logs_attempt(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = _register_and_login(client)
    stub = StubProvider([ai_provider.AIProviderError("AI provider timed out.")])
    monkeypatch.setattr(ai_provider, "get_ai_provider", lambda: stub)

    resp = client.post("/extract", json={"text": "Report due Friday"}, headers=headers)
    assert resp.status_code == 503
    assert "unavailable" in resp.json()["detail"].lower()

    logs = db_session.scalars(select(ExtractionLog)).all()
    assert len(logs) == 1
    assert logs[0].success is False
    assert logs[0].items_returned == 0
    assert logs[0].input_length == len("Report due Friday")


def test_extract_rate_limit_30_per_kolkata_day(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = _register_and_login(client)
    user_id = client.get("/auth/me", headers=headers).json()["id"]

    # Insert 1 log from yesterday (before midnight Asia/Kolkata) - should NOT count today.
    now_kolkata = datetime.now(KOLKATA_TZ)
    day_start_utc = datetime.combine(now_kolkata.date(), time.min, tzinfo=KOLKATA_TZ).astimezone(
        timezone.utc
    )
    yesterday_log = ExtractionLog(
        user_id=user_id,
        input_length=50,
        items_returned=1,
        success=True,
        latency_ms=100,
        created_at=day_start_utc - timedelta(minutes=5),
    )
    db_session.add(yesterday_log)

    # Insert 29 logs from today (including failed ones)
    for i in range(29):
        db_session.add(
            ExtractionLog(
                user_id=user_id,
                input_length=20,
                items_returned=0,
                success=(i % 2 == 0),
                latency_ms=100,
                created_at=day_start_utc + timedelta(minutes=i + 1),
            )
        )
    db_session.add(DailyCounter(day=now_kolkata.date() - timedelta(days=1), key=user_ai_counter_key(user_id), count=5))
    db_session.add(DailyCounter(day=now_kolkata.date(), key=user_ai_counter_key(user_id), count=29))
    db_session.commit()

    stub = StubProvider(["[]", "[]"])
    monkeypatch.setattr(ai_provider, "get_ai_provider", lambda: stub)

    # 30th request today should succeed
    ok_resp = client.post("/extract", json={"text": "30th request"}, headers=headers)
    assert ok_resp.status_code == 200

    # 31st request today should be rate limited (429)
    limited_resp = client.post("/extract", json={"text": "31st request"}, headers=headers)
    assert limited_resp.status_code == 429


def test_gemini_key_sent_in_header_and_never_leaked(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    secret_api_key = "SUPER-SECRET-GEMINI-KEY-12345"
    captured_request: dict = {}

    def _fake_post(url: str, headers: dict, json: dict, timeout: float):
        captured_request["url"] = url
        captured_request["headers"] = headers
        captured_request["json"] = json
        captured_request["timeout"] = timeout
        raise httpx2.HTTPError(f"Simulated network failure contacting {url} with {secret_api_key}")

    monkeypatch.setattr(httpx2, "post", _fake_post)
    monkeypatch.setattr(
        ai_provider,
        "get_ai_provider",
        lambda: GeminiProvider(api_key=secret_api_key, model="gemini-2.5-flash"),
    )

    headers = _register_and_login(client)
    with caplog.at_level(logging.DEBUG):
        resp = client.post("/extract", json={"text": "Quiz tomorrow"}, headers=headers)

    assert resp.status_code == 503
    assert secret_api_key not in captured_request["url"]
    assert captured_request["headers"]["x-goog-api-key"] == secret_api_key
    assert captured_request["json"]["generationConfig"]["temperature"] == 0
    assert secret_api_key not in resp.text
    assert secret_api_key not in caplog.text

    # Also verify AIProviderError raised directly never leaks the key
    provider = GeminiProvider(api_key=secret_api_key, model="gemini-2.5-flash")
    with pytest.raises(ai_provider.AIProviderError) as exc_info:
        provider.extract_raw("Quiz tomorrow", date(2026, 12, 10), "Asia/Kolkata", timeout=5.0)
    assert secret_api_key not in str(exc_info.value)


def test_extract_global_daily_cap_enforced_across_users(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers_user1 = _register_and_login(client, email="user1@example.com")
    headers_user2 = _register_and_login(client, email="user2@example.com")
    user1_id = client.get("/auth/me", headers=headers_user1).json()["id"]

    now_kolkata = datetime.now(KOLKATA_TZ)
    day_start_utc = datetime.combine(now_kolkata.date(), time.min, tzinfo=KOLKATA_TZ).astimezone(
        timezone.utc
    )

    # Lower global cap to 3 for test speed via monkeypatch on settings
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "GLOBAL_DAILY_AI_LIMIT", 3)

    # 2 logs from user1 today, 1 from yesterday (yesterday must not count)
    db_session.add(
        ExtractionLog(
            user_id=user1_id,
            input_length=10,
            items_returned=1,
            success=True,
            latency_ms=50,
            created_at=day_start_utc - timedelta(minutes=1),
        )
    )
    for i in range(2):
        db_session.add(
            ExtractionLog(
                user_id=user1_id,
                input_length=10,
                items_returned=0,
                success=True,
                latency_ms=50,
                created_at=day_start_utc + timedelta(minutes=i + 1),
            )
        )
    db_session.add(DailyCounter(day=now_kolkata.date() - timedelta(days=1), key=GLOBAL_AI_COUNTER_KEY, count=1))
    db_session.add(DailyCounter(day=now_kolkata.date(), key=GLOBAL_AI_COUNTER_KEY, count=2))
    db_session.add(DailyCounter(day=now_kolkata.date(), key=user_ai_counter_key(user1_id), count=2))
    db_session.commit()

    stub = StubProvider(["[]", "[]"])
    monkeypatch.setattr(ai_provider, "get_ai_provider", lambda: stub)

    # User 2's 1st request today is global #3 -> allowed
    ok_resp = client.post("/extract", json={"text": "Exam Friday"}, headers=headers_user2)
    assert ok_resp.status_code == 200

    # User 2's 2nd request today hits global cap (3) -> 429 with friendly message, no provider name
    cap_resp = client.post("/extract", json={"text": "Quiz Monday"}, headers=headers_user2)
    assert cap_resp.status_code == 429
    detail = cap_resp.json()["detail"]
    assert "daily ai capacity" in detail.lower()
    assert "manual entry" in detail.lower()
    assert "gemini" not in detail.lower()


def test_extract_provider_429_maps_to_friendly_429_and_logs(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Fake429Response:
        status_code = 429

    monkeypatch.setattr(httpx2, "post", lambda *_args, **_kwargs: Fake429Response())
    monkeypatch.setattr(
        ai_provider,
        "get_ai_provider",
        lambda: GeminiProvider(api_key="dummy-key", model="gemini-2.5-flash"),
    )

    headers = _register_and_login(client, email="quota429@example.com")
    resp = client.post("/extract", json={"text": "Submit invoice tomorrow"}, headers=headers)
    assert resp.status_code == 429
    detail = resp.json()["detail"]
    assert detail == "The AI service is busy. Try again in a minute, or add the deadline manually."
    assert "gemini" not in detail.lower()

    logs = db_session.scalars(select(ExtractionLog)).all()
    assert len(logs) == 1
    assert logs[0].success is False
    assert logs[0].items_returned == 0


def test_get_usage_unauthenticated_rejected(client: TestClient) -> None:
    assert client.get("/usage").status_code == 401


def test_get_usage_counts_kolkata_today_including_failures(
    client: TestClient,
    db_session: Session,
) -> None:
    headers = _register_and_login(client, email="usage@example.com")
    user_id = client.get("/auth/me", headers=headers).json()["id"]

    now_kolkata = datetime.now(KOLKATA_TZ)
    day_start_utc = datetime.combine(now_kolkata.date(), time.min, tzinfo=KOLKATA_TZ).astimezone(
        timezone.utc
    )

    # 1 log from yesterday (must not count)
    db_session.add(
        ExtractionLog(
            user_id=user_id,
            input_length=20,
            items_returned=1,
            success=True,
            latency_ms=50,
            created_at=day_start_utc - timedelta(minutes=2),
        )
    )
    # 2 logs from today (1 success, 1 failure)
    db_session.add(
        ExtractionLog(
            user_id=user_id,
            input_length=30,
            items_returned=2,
            success=True,
            latency_ms=100,
            created_at=day_start_utc + timedelta(minutes=1),
        )
    )
    db_session.add(
        ExtractionLog(
            user_id=user_id,
            input_length=40,
            items_returned=0,
            success=False,
            latency_ms=80,
            created_at=day_start_utc + timedelta(minutes=5),
        )
    )
    db_session.add(DailyCounter(day=now_kolkata.date() - timedelta(days=1), key=user_ai_counter_key(user_id), count=1))
    db_session.add(DailyCounter(day=now_kolkata.date(), key=user_ai_counter_key(user_id), count=2))
    db_session.commit()

    resp = client.get("/usage", headers=headers)
    assert resp.status_code == 200
    assert resp.json() == {"used": 2, "limit": 30}
