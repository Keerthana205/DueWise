from collections.abc import Generator
import threading
from urllib.parse import parse_qs, urlparse
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.config import get_settings


class Base(DeclarativeBase):
    pass


def normalize_database_url(database_url: str) -> str:
    url = database_url.strip()
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


def create_db_engine(database_url: str) -> Engine:
    normalized = normalize_database_url(database_url)
    is_sqlite = normalized.startswith("sqlite")

    if is_sqlite:
        engine = create_engine(
            normalized,
            connect_args={"check_same_thread": False},
            future=True,
        )

        @event.listens_for(engine, "connect")
        def _enable_sqlite_foreign_keys(dbapi_connection, _connection_record) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA busy_timeout=5000")
            cursor.close()

        return engine

    parsed = urlparse(normalized)
    query_params = parse_qs(parsed.query)
    connect_args = {} if "sslmode" in query_params else {"sslmode": "require"}

    return create_engine(
        normalized,
        poolclass=NullPool,
        connect_args=connect_args,
        future=True,
    )


settings = get_settings()
engine = create_db_engine(settings.DATABASE_URL)
SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False, expire_on_commit=False)

_init_lock = threading.Lock()
_tables_initialized = False


def ensure_tables_created(target_engine: Engine | None = None) -> bool:
    """Create missing tables at most once per process; safe and idempotent on cold starts."""
    global _tables_initialized
    if _tables_initialized:
        return False

    with _init_lock:
        if _tables_initialized:
            return False
        import app.models  # noqa: F401

        Base.metadata.create_all(bind=target_engine or engine, checkfirst=True)
        _tables_initialized = True
        return True


def reset_tables_initialized_for_tests() -> None:
    global _tables_initialized
    with _init_lock:
        _tables_initialized = False


def get_db() -> Generator[Session, None, None]:
    ensure_tables_created()
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
