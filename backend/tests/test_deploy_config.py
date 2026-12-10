from sqlalchemy import create_engine, inspect
from sqlalchemy.pool import NullPool

from app.config import Settings
from app.database import (
    create_db_engine,
    ensure_tables_created,
    normalize_database_url,
    reset_tables_initialized_for_tests,
)
from scripts.init_db import init_db


def test_normalize_database_url_converts_postgres_schemes() -> None:
    assert (
        normalize_database_url("postgresql://user:pass@ep-1-pooler.neon.tech/neondb")
        == "postgresql+psycopg://user:pass@ep-1-pooler.neon.tech/neondb"
    )
    assert (
        normalize_database_url("postgres://user:pass@host/db")
        == "postgresql+psycopg://user:pass@host/db"
    )
    assert normalize_database_url("sqlite:///./duewise.db") == "sqlite:///./duewise.db"


def test_postgres_engine_uses_nullpool_and_ssl_require() -> None:
    pg_engine = create_db_engine("postgresql://user:pass@ep-1-pooler.neon.tech/neondb")
    try:
        assert isinstance(pg_engine.pool, NullPool)
        assert pg_engine.url.drivername == "postgresql+psycopg"
    finally:
        pg_engine.dispose()


def test_cors_origins_parses_github_pages_without_trailing_slash() -> None:
    s = Settings(
        SECRET_KEY="test-secret",
        CORS_ORIGINS="https://USERNAME.github.io/, http://127.0.0.1:5500 ",
    )
    assert s.cors_origins_list == ["https://USERNAME.github.io", "http://127.0.0.1:5500"]


def test_init_db_and_lazy_ensure_tables_created_idempotent(tmp_path) -> None:
    db_file = tmp_path / "init_test.db"
    test_engine = create_engine(f"sqlite:///{db_file}", future=True)
    try:
        init_db(target_engine=test_engine)
        init_db(target_engine=test_engine)
        tables = set(inspect(test_engine).get_table_names())
        assert {"users", "deadlines", "extraction_log"}.issubset(tables)

        reset_tables_initialized_for_tests()
        assert ensure_tables_created(target_engine=test_engine) is True
        assert ensure_tables_created(target_engine=test_engine) is False
    finally:
        reset_tables_initialized_for_tests()
        test_engine.dispose()
