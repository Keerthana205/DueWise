from datetime import datetime, time, timezone
import time as time_mod
from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import APP_TZ, get_settings
from app.models import ExtractionLog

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


def get_user_daily_usage(db: Session, user_id: int) -> tuple[int, int, datetime]:
    """Return (used_today, daily_limit, now_local) for the current Asia/Kolkata day."""
    settings = get_settings()
    now_local = datetime.now(APP_TZ)
    day_start_utc = datetime.combine(now_local.date(), time.min, tzinfo=APP_TZ).astimezone(
        timezone.utc
    )
    used_today = (
        db.scalar(
            select(func.count(ExtractionLog.id)).where(
                ExtractionLog.user_id == user_id,
                ExtractionLog.created_at >= day_start_utc,
            )
        )
        or 0
    )
    return used_today, settings.EXTRACTION_DAILY_LIMIT, now_local


def enforce_ai_rate_limits(db: Session, user_id: int) -> datetime:
    """Check global and per-user daily AI limits (midnight Asia/Kolkata) and return now in APP_TZ."""
    settings = get_settings()
    used_today, daily_limit, now_local = get_user_daily_usage(db=db, user_id=user_id)
    day_start_utc = datetime.combine(now_local.date(), time.min, tzinfo=APP_TZ).astimezone(
        timezone.utc
    )

    used_global_today = (
        db.scalar(
            select(func.count(ExtractionLog.id)).where(
                ExtractionLog.created_at >= day_start_utc,
            )
        )
        or 0
    )
    if used_global_today >= settings.GLOBAL_DAILY_AI_LIMIT:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=GLOBAL_CAPACITY_MESSAGE,
        )

    if used_today >= daily_limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily extraction limit reached. Please try again tomorrow.",
        )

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
