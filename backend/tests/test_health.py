from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.database import get_db
from app.main import app


def test_health_ok(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_health_unavailable_when_db_fails() -> None:
    class BrokenSession:
        def execute(self, *_args, **_kwargs):
            raise OperationalError("SELECT 1", {}, Exception("db down"))

    def _override_broken_db():
        yield BrokenSession()

    app.dependency_overrides[get_db] = _override_broken_db
    try:
        with TestClient(app) as test_client:
            response = test_client.get("/health")
        assert response.status_code == 503
        assert response.json() == {"status": "unavailable"}
    finally:
        app.dependency_overrides.clear()
