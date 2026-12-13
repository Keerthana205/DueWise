from datetime import date, datetime, time, timedelta, timezone
import json
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import ai_provider
from app.config import APP_TZ
from app.models import ExtractionLog


def _auth_headers(client: TestClient, email: str = "summary@example.com") -> dict[str, str]:
    reg = client.post("/auth/register", json={"email": email, "password": "strongpassword123", "confirm_adult": True})
    assert reg.status_code == 201
    login = client.post("/auth/login", json={"email": email, "password": "strongpassword123"})
    assert login.status_code == 200
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


class StubSummaryProvider:
    def __init__(self, response: str | Exception) -> None:
        self.response = response
        self.calls: list[dict] = []

    def extract_raw(self, text: str, today: date, timezone: str, timeout: float) -> str:
        return "[]"

    def summarize_raw(
        self,
        items: list[dict[str, str]],
        today: date,
        timezone: str,
        timeout: float,
    ) -> str:
        self.calls.append({"items": items, "today": today, "timezone": timezone})
        if isinstance(self.response, Exception):
            raise self.response
        return self.response


def test_summary_no_open_deadlines_skips_ai_and_returns_fixed_message(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = _auth_headers(client)
    stub = StubSummaryProvider(json.dumps(["Should not be called"]))
    monkeypatch.setattr(ai_provider, "get_ai_provider", lambda: stub)

    resp = client.post("/summary", headers=headers)
    assert resp.status_code == 200
    assert resp.json() == {"items": ["You have no open deadlines right now."]}
    assert stub.calls == []
    assert db_session.scalars(select(ExtractionLog)).all() == []


def test_summary_sends_only_title_date_category_and_logs(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = _auth_headers(client)
    client.post(
        "/deadlines",
        headers=headers,
        json={
            "items": [
                {
                    "title": "Submit thesis draft",
                    "due_date": "2026-12-15",
                    "category": "student",
                    "notes": "PRIVATE NOTES MUST NOT BE SENT",
                }
            ]
        },
    )

    stub = StubSummaryProvider(
        json.dumps(["Focus on Submit thesis draft first.", "Block 2 hours today.", "Done?", "Extra 4th"])
    )
    monkeypatch.setattr(ai_provider, "get_ai_provider", lambda: stub)

    resp = client.post("/summary", headers=headers)
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["items"]) == 3

    sent_items = stub.calls[0]["items"]
    assert sent_items == [
        {"title": "Submit thesis draft", "due_date": "2026-12-15", "category": "student"}
    ]

    logs = db_session.scalars(select(ExtractionLog)).all()
    assert len(logs) == 1
    assert logs[0].success is True
    assert logs[0].items_returned == 3


def test_summary_shares_daily_limit_and_error_mapping(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = _auth_headers(client)
    user_id = client.get("/auth/me", headers=headers).json()["id"]
    client.post(
        "/deadlines",
        headers=headers,
        json={"items": [{"title": "Task", "due_date": "2026-12-15", "category": "work"}]},
    )

    # Provider 429 maps to 429 busy message
    stub_429 = StubSummaryProvider(ai_provider.AIRateLimitError("busy"))
    monkeypatch.setattr(ai_provider, "get_ai_provider", lambda: stub_429)
    resp_429 = client.post("/summary", headers=headers)
    assert resp_429.status_code == 429
    assert resp_429.json()["detail"] == "The AI service is busy. Try again in a minute, or add the deadline manually."

    # Fill remaining 29 slots in extraction_log for today (total 30 with the failed attempt above)
    now_local = datetime.now(APP_TZ)
    day_start_utc = datetime.combine(now_local.date(), time.min, tzinfo=APP_TZ).astimezone(
        timezone.utc
    )
    for i in range(29):
        db_session.add(
            ExtractionLog(
                user_id=user_id,
                input_length=10,
                items_returned=1,
                success=True,
                latency_ms=10,
                created_at=day_start_utc + timedelta(minutes=i + 1),
            )
        )
    db_session.commit()

    # 31st AI call (via /summary) is blocked by shared 30/day limit
    resp_limit = client.post("/summary", headers=headers)
    assert resp_limit.status_code == 429
