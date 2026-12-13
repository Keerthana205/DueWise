from datetime import date, datetime, timedelta, timezone
from fastapi.testclient import TestClient
from icalendar import Calendar
import pytest

from app.config import APP_TZ
from app.routers import deadlines as deadlines_router


def _auth_headers(client: TestClient, email: str = "user@example.com") -> dict[str, str]:
    reg = client.post("/auth/register", json={"email": email, "password": "strongpassword123", "confirm_adult": True})
    assert reg.status_code == 201
    login = client.post("/auth/login", json={"email": email, "password": "strongpassword123"})
    assert login.status_code == 200
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def test_create_deadlines_all_day_and_timed_asia_kolkata_to_utc(client: TestClient) -> None:
    headers = _auth_headers(client)
    resp = client.post(
        "/deadlines",
        headers=headers,
        json={
            "items": [
                {
                    "title": "  Pay electricity bill  ",
                    "due_date": "2026-12-20",
                    "due_time": None,
                    "category": "subscription",
                    "priority": "medium",
                },
                {
                    "title": "Submit project demo",
                    "due_date": "2026-12-20",
                    "due_time": "14:30",
                    "category": "work",
                    "priority": "high",
                    "notes": "Bring slides",
                },
            ]
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert len(data) == 2

    all_day_item = data[0]
    assert all_day_item["title"] == "Pay electricity bill"
    assert all_day_item["all_day"] is True
    # 23:59 IST (+05:30) == 18:29 UTC
    assert datetime.fromisoformat(all_day_item["due_at"]) == datetime(
        2026, 12, 20, 18, 29, tzinfo=timezone.utc
    )

    timed_item = data[1]
    assert timed_item["all_day"] is False
    # 14:30 IST (+05:30) == 09:00 UTC
    assert datetime.fromisoformat(timed_item["due_at"]) == datetime(
        2026, 12, 20, 9, 0, tzinfo=timezone.utc
    )


def test_create_deadlines_skips_exact_duplicates(client: TestClient) -> None:
    headers = _auth_headers(client)
    first = client.post(
        "/deadlines",
        headers=headers,
        json={
            "items": [
                {
                    "title": "Renew gym",
                    "due_date": "2026-12-25",
                    "due_time": None,
                    "category": "subscription",
                    "priority": "low",
                },
                {
                    "title": "Renew gym",
                    "due_date": "2026-12-25",
                    "due_time": None,
                    "category": "subscription",
                    "priority": "low",
                },
            ]
        },
    )
    assert first.status_code == 201
    assert len(first.json()) == 1

    # Posting the same item again alongside a new one skips the duplicate
    second = client.post(
        "/deadlines",
        headers=headers,
        json={
            "items": [
                {
                    "title": "Renew gym",
                    "due_date": "2026-12-25",
                    "due_time": None,
                    "category": "subscription",
                    "priority": "low",
                },
                {
                    "title": "Renew cloud",
                    "due_date": "2026-12-26",
                    "due_time": None,
                    "category": "subscription",
                    "priority": "medium",
                },
            ]
        },
    )
    assert second.status_code == 201
    saved = second.json()
    assert len(saved) == 1
    assert saved[0]["title"] == "Renew cloud"


def test_create_deadlines_validation_errors(client: TestClient) -> None:
    headers = _auth_headers(client)

    # Empty list
    assert client.post("/deadlines", headers=headers, json={"items": []}).status_code == 422

    # Over 10 items
    too_many = [
        {
            "title": f"Task {i}",
            "due_date": "2026-12-20",
            "category": "work",
        }
        for i in range(11)
    ]
    assert client.post("/deadlines", headers=headers, json={"items": too_many}).status_code == 422

    # Blank title
    assert (
        client.post(
            "/deadlines",
            headers=headers,
            json={"items": [{"title": "   ", "due_date": "2026-12-20", "category": "work"}]},
        ).status_code
        == 422
    )

    # Notes over 500 chars
    assert (
        client.post(
            "/deadlines",
            headers=headers,
            json={
                "items": [
                    {
                        "title": "Valid",
                        "due_date": "2026-12-20",
                        "category": "work",
                        "notes": "n" * 501,
                    }
                ]
            },
        ).status_code
        == 422
    )

    # Invalid due_time
    assert (
        client.post(
            "/deadlines",
            headers=headers,
            json={
                "items": [
                    {
                        "title": "Valid",
                        "due_date": "2026-12-20",
                        "due_time": "25:99",
                        "category": "work",
                    }
                ]
            },
        ).status_code
        == 422
    )


def test_list_deadlines_grouping_midnight_and_friday_week_boundaries(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = _auth_headers(client)
    # Create deadlines around Friday 2026-12-11 10:00 IST
    client.post(
        "/deadlines",
        headers=headers,
        json={
            "items": [
                {"title": "Yesterday late", "due_date": "2026-12-10", "due_time": "23:59", "category": "work"},
                {"title": "Today passed", "due_date": "2026-12-11", "due_time": "09:00", "category": "work"},
                {"title": "Today later", "due_date": "2026-12-11", "due_time": "18:00", "category": "student"},
                {"title": "Today all day", "due_date": "2026-12-11", "due_time": None, "category": "other"},
                {"title": "Saturday early", "due_date": "2026-12-12", "due_time": "00:01", "category": "student"},
                {"title": "Sunday end", "due_date": "2026-12-13", "due_time": "23:59", "category": "subscription"},
                {"title": "Monday next", "due_date": "2026-12-14", "due_time": "00:01", "category": "work"},
            ]
        },
    )

    class FakeDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            fixed = datetime(2026, 12, 11, 10, 0, 0, tzinfo=APP_TZ)
            return fixed.astimezone(tz) if tz else fixed.replace(tzinfo=None)

    monkeypatch.setattr(deadlines_router, "datetime", FakeDatetime)

    resp = client.get("/deadlines", headers=headers)
    assert resp.status_code == 200
    groups = resp.json()

    assert [d["title"] for d in groups["overdue"]] == ["Yesterday late", "Today passed"]
    assert [d["title"] for d in groups["today"]] == ["Today later", "Today all day"]
    assert [d["title"] for d in groups["this_week"]] == ["Saturday early", "Sunday end"]
    assert [d["title"] for d in groups["later"]] == ["Monday next"]


def test_list_deadlines_sunday_boundary(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = _auth_headers(client)
    client.post(
        "/deadlines",
        headers=headers,
        json={
            "items": [
                {"title": "Sunday passed", "due_date": "2026-12-13", "due_time": "09:00", "category": "work"},
                {"title": "Sunday evening", "due_date": "2026-12-13", "due_time": "18:00", "category": "work"},
                {"title": "Monday morning", "due_date": "2026-12-14", "due_time": "09:00", "category": "work"},
            ]
        },
    )

    class SundayDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            fixed = datetime(2026, 12, 13, 12, 0, 0, tzinfo=APP_TZ)
            return fixed.astimezone(tz) if tz else fixed.replace(tzinfo=None)

    monkeypatch.setattr(deadlines_router, "datetime", SundayDatetime)

    groups = client.get("/deadlines", headers=headers).json()
    assert [d["title"] for d in groups["overdue"]] == ["Sunday passed"]
    assert [d["title"] for d in groups["today"]] == ["Sunday evening"]
    assert groups["this_week"] == []
    assert [d["title"] for d in groups["later"]] == ["Monday morning"]


def test_list_deadlines_filters_status_category_and_limit(client: TestClient) -> None:
    headers = _auth_headers(client)
    created = client.post(
        "/deadlines",
        headers=headers,
        json={
            "items": [
                {"title": "Past done", "due_date": "2026-12-01", "category": "student"},
                {"title": "Open student", "due_date": "2026-12-20", "category": "student"},
                {"title": "Open work", "due_date": "2026-12-21", "category": "work"},
            ]
        },
    ).json()

    # Mark first deadline done
    done_id = created[0]["id"]
    assert client.patch(f"/deadlines/{done_id}", headers=headers, json={"status": "done"}).status_code == 200

    # Filter by category=student (open only)
    student_resp = client.get("/deadlines?category=student", headers=headers).json()
    all_student = (
        student_resp["overdue"]
        + student_resp["today"]
        + student_resp["this_week"]
        + student_resp["later"]
    )
    assert [d["title"] for d in all_student] == ["Open student"]

    # Filter by status=done: overdue must be empty, done must contain Past done
    done_resp = client.get("/deadlines?status=done", headers=headers).json()
    assert done_resp["overdue"] == []
    assert [d["title"] for d in done_resp["done"]] == ["Past done"]

    # Limit validation
    assert client.get("/deadlines?limit=201", headers=headers).status_code == 422


def test_patch_deadline_recomputes_due_at_and_clears_time_to_all_day(client: TestClient) -> None:
    headers = _auth_headers(client)
    item = client.post(
        "/deadlines",
        headers=headers,
        json={
            "items": [
                {
                    "title": "Timed task",
                    "due_date": "2026-12-20",
                    "due_time": "10:00",
                    "category": "work",
                }
            ]
        },
    ).json()[0]
    assert item["all_day"] is False

    # Change date only -> keeps 10:00 IST
    updated_date = client.patch(
        f"/deadlines/{item['id']}",
        headers=headers,
        json={"due_date": "2026-12-22"},
    ).json()
    assert updated_date["all_day"] is False
    assert datetime.fromisoformat(updated_date["due_at"]) == datetime(
        2026, 12, 22, 4, 30, tzinfo=timezone.utc
    )

    # Clear due_time -> becomes all_day=True at 23:59 IST (18:29 UTC)
    cleared = client.patch(
        f"/deadlines/{item['id']}",
        headers=headers,
        json={"due_time": None, "status": "done"},
    ).json()
    assert cleared["all_day"] is True
    assert cleared["status"] == "done"
    assert datetime.fromisoformat(cleared["due_at"]) == datetime(
        2026, 12, 22, 18, 29, tzinfo=timezone.utc
    )


def test_ownership_returns_404_for_other_users_deadline(client: TestClient) -> None:
    headers_a = _auth_headers(client, email="owner@example.com")
    headers_b = _auth_headers(client, email="other@example.com")

    created = client.post(
        "/deadlines",
        headers=headers_a,
        json={"items": [{"title": "Private task", "due_date": "2026-12-20", "category": "work"}]},
    ).json()[0]

    patch_resp = client.patch(
        f"/deadlines/{created['id']}",
        headers=headers_b,
        json={"title": "Hacked"},
    )
    assert patch_resp.status_code == 404

    delete_resp = client.delete(f"/deadlines/{created['id']}", headers=headers_b)
    assert delete_resp.status_code == 404


def test_delete_own_deadline_returns_204(client: TestClient) -> None:
    headers = _auth_headers(client)
    created = client.post(
        "/deadlines",
        headers=headers,
        json={"items": [{"title": "Delete me", "due_date": "2026-12-20", "category": "other"}]},
    ).json()[0]

    del_resp = client.delete(f"/deadlines/{created['id']}", headers=headers)
    assert del_resp.status_code == 204


def test_ics_export_valid_escaping_folding_and_open_only(client: TestClient) -> None:
    headers = _auth_headers(client)
    long_title = "Submit, review; escape\\all\x07 " + ("A" * 80)
    created = client.post(
        "/deadlines",
        headers=headers,
        json={
            "items": [
                {
                    "title": long_title,
                    "due_date": "2026-12-20",
                    "due_time": None,
                    "category": "student",
                    "notes": "Line 1; part, two\nLine 2",
                },
                {
                    "title": "Timed meeting",
                    "due_date": "2026-12-21",
                    "due_time": "14:30",
                    "category": "work",
                },
                {
                    "title": "Completed item",
                    "due_date": "2026-12-22",
                    "category": "other",
                },
            ]
        },
    ).json()

    # Mark third item done so it is excluded from export
    client.patch(f"/deadlines/{created[2]['id']}", headers=headers, json={"status": "done"})

    resp = client.get("/deadlines/export.ics", headers=headers)
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/calendar")
    assert 'filename="duewise-deadlines.ics"' in resp.headers["content-disposition"]

    raw_text = resp.content.decode("utf-8")
    assert "\r\n" in raw_text
    for line in raw_text.split("\r\n"):
        assert len(line.encode("utf-8")) <= 75

    cal = Calendar.from_ical(resp.content)
    events = [comp for comp in cal.walk() if comp.name == "VEVENT"]
    assert len(events) == 2

    ev1, ev2 = events
    assert str(ev1.get("UID")) == f"deadline-{created[0]['id']}@duewise.app"
    assert ev1.get("DTSTAMP") is not None
    assert "\x07" not in str(ev1.get("SUMMARY"))
    assert "," in str(ev1.get("SUMMARY"))
    assert ";" in str(ev1.get("SUMMARY"))
    assert "\\" in str(ev1.get("SUMMARY"))
    assert ev1.get("DTSTART").dt == date(2026, 12, 20)
    assert ev1.get("DTEND").dt == date(2026, 12, 21)

    assert str(ev2.get("UID")) == f"deadline-{created[1]['id']}@duewise.app"
    dt_start = ev2.get("DTSTART").dt
    dt_end = ev2.get("DTEND").dt
    assert dt_start == datetime(2026, 12, 21, 9, 0, tzinfo=timezone.utc)
    assert dt_end == dt_start + timedelta(minutes=30)
