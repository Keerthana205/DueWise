from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Deadline, ExtractionLog, User


def _register_and_login(client: TestClient, email: str = "delete@example.com") -> tuple[dict[str, str], int]:
    reg = client.post("/auth/register", json={"email": email, "password": "strongpassword123", "confirm_adult": True})
    assert reg.status_code == 201
    user_id = reg.json()["id"]
    login = client.post("/auth/login", json={"email": email, "password": "strongpassword123"})
    assert login.status_code == 200
    return {"Authorization": f"Bearer {login.json()['access_token']}"}, user_id


def test_delete_account_wrong_password_deletes_nothing(
    client: TestClient,
    db_session: Session,
) -> None:
    headers, user_id = _register_and_login(client)
    client.post(
        "/deadlines",
        headers=headers,
        json={"items": [{"title": "Keep me", "due_date": "2026-12-20", "category": "work"}]},
    )

    resp = client.request("DELETE", "/account", headers=headers, json={"password": "wrongpassword"})
    assert resp.status_code == 401
    assert db_session.get(User, user_id) is not None
    assert len(db_session.scalars(select(Deadline).where(Deadline.user_id == user_id)).all()) == 1


def test_delete_account_correct_password_cascades_and_invalidates_token(
    client: TestClient,
    db_session: Session,
) -> None:
    headers, user_id = _register_and_login(client)
    client.post(
        "/deadlines",
        headers=headers,
        json={"items": [{"title": "Gone soon", "due_date": "2026-12-20", "category": "student"}]},
    )
    db_session.add(
        ExtractionLog(
            user_id=user_id,
            input_length=25,
            items_returned=1,
            success=True,
            latency_ms=100,
        )
    )
    db_session.commit()

    resp = client.request("DELETE", "/account", headers=headers, json={"password": "strongpassword123"})
    assert resp.status_code == 204

    assert db_session.get(User, user_id) is None
    assert db_session.scalars(select(Deadline).where(Deadline.user_id == user_id)).all() == []
    assert db_session.scalars(select(ExtractionLog).where(ExtractionLog.user_id == user_id)).all() == []

    # Old token must now return 401
    assert client.get("/auth/me", headers=headers).status_code == 401
    assert client.get("/deadlines", headers=headers).status_code == 401
