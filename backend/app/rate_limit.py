from datetime import date, datetime
import time as time_mod
from fastapi import HTTPException, status
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import APP_TZ, get_settings
from app.models import DailyCounter, ExtractionLog

GLOBAL_CAPACITY_MESSAGE = (
    "DueWise has reached its daily AI capacity. Manual entry still works."
)
PROVIDER_BUSY_MESSAGE = (
    "The AI service is busy. Try again in a minute, or add the deadline manually."
)
AI_UNAVAILABLE_MESSAGE = (
    "AI service is temporarily unavailable. Please try again or add the deadline manually."
)
AI_INVALID_OUTPUT_MESSAGE = (
    "Could not extract structured deadlines. Please try again or add the deadline manually."
)

SIGNUP_COUNTER_KEY = "signup"
GLOBAL_AI_COUNTER_KEY = "ai_global"


def user_ai_counter_key(user_id: int) -> str:
    return f"ai_user:{user_id}"


def _ensure_counter_row(db: Session, day_local: date, key: str) -> None:
    bind = db.get_bind()
    dialect_name = bind.dialect.name if bind is not None else ""
    if dialect_name == "sqlite":
        stmt = (
            sqlite_insert(DailyCounter)
            .values(day=day_local, key=key, count=0)
            .on_conflict_do_nothing(index_elements=["day", "key"])
        )
        db.execute(stmt)
        return
    if dialect_name == "postgresql":
        stmt = (
            pg_insert(DailyCounter)
            .values(day=day_local, key=key, count=0)
            .on_conflict_do_nothing(index_elements=["day", "key"])
        )
        db.execute(stmt)
        return

    existing = db.scalar(
        select(DailyCounter.count).where(DailyCounter.day == day_local, DailyCounter.key == key)
    )
    if existing is None:
        try:
            with db.begin_nested():
                db.add(DailyCounter(day=day_local, key=key, count=0))
                db.flush()
        except IntegrityError:
            pass


def reserve_counter_slot(db: Session, day_local: date, key: str, limit: int) -> bool:
    """Atomically increment (day, key) if count < limit. Returns True if reserved."""
    if limit <= 0:
        return False
    _ensure_counter_row(db, day_local, key)
    res = db.execute(
        update(DailyCounter)
        .where(
            DailyCounter.day == day_local,
            DailyCounter.key == key,
            DailyCounter.count < limit,
        )
        .values(count=DailyCounter.count + 1)
    )
    return (res.rowcount or 0) > 0


def delete_user_counters(db: Session, user_id: int) -> None:
    """Remove per-user daily counters while preserving global and signup counters."""
    db.execute(delete(DailyCounter).where(DailyCounter.key == user_ai_counter_key(user_id)))


def get_user_daily_usage(db: Session, user_id: int) -> tuple[int, int, datetime]:
    """Return (used_today, daily_limit, now_local) for the current Asia/Kolkata day."""
    settings = get_settings()
    now_local = datetime.now(APP_TZ)
    used_today = (
        db.scalar(
            select(DailyCounter.count).where(
                DailyCounter.day == now_local.date(),
                DailyCounter.key == user_ai_counter_key(user_id),
            )
        )
        or 0
    )
    return used_today, settings.EXTRACTION_DAILY_LIMIT, now_local


def enforce_ai_rate_limits(db: Session, user_id: int) -> datetime:
    """Atomically reserve global and per-user AI slots and commit before calling Gemini."""
    settings = get_settings()
    now_local = datetime.now(APP_TZ)
    today_local = now_local.date()

    if not reserve_counter_slot(
        db, today_local, GLOBAL_AI_COUNTER_KEY, settings.GLOBAL_DAILY_AI_LIMIT
    ):
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=GLOBAL_CAPACITY_MESSAGE,
        )

    if not reserve_counter_slot(
        db, today_local, user_ai_counter_key(user_id), settings.EXTRACTION_DAILY_LIMIT
    ):
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily extraction limit reached. Please try again tomorrow.",
        )

    db.commit()
    return now_local


def log_ai_attempt(
    db: Session,
    user_id: int,
    input_length: int,
    items_returned: int,
    success: bool,
    start_monotonic: float,
) -> None:
    latency_ms = max(0, int((time_mod.monotonic() - start_monotonic) * 1000))
    log_entry = ExtractionLog(
        user_id=user_id,
        input_length=input_length,
        items_returned=items_returned,
        success=success,
        latency_ms=latency_ms,
    )
    db.add(log_entry)
    db.commit()
