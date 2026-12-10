from datetime import datetime, time, timezone
import time as time_mod
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai_provider import AIOutputError, AIProviderError, AIRateLimitError, extract_deadlines
from app.auth import get_current_user
from app.config import get_settings
from app.database import get_db
from app.models import ExtractionLog, User
from app.schemas import ExtractRequest, ExtractResponse

router = APIRouter(tags=["extract"])
KOLKATA_TZ = ZoneInfo("Asia/Kolkata")
GLOBAL_CAPACITY_MESSAGE = (
    "DueWise has reached its daily AI capacity. Manual entry still works."
)


@router.post("/extract", response_model=ExtractResponse)
def extract(
    payload: ExtractRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExtractResponse:
    settings = get_settings()
    now_kolkata = datetime.now(KOLKATA_TZ)
    today_kolkata = now_kolkata.date()
    day_start_utc = datetime.combine(today_kolkata, time.min, tzinfo=KOLKATA_TZ).astimezone(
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

    used_today = (
        db.scalar(
            select(func.count(ExtractionLog.id)).where(
                ExtractionLog.user_id == current_user.id,
                ExtractionLog.created_at >= day_start_utc,
            )
        )
        or 0
    )
    if used_today >= settings.EXTRACTION_DAILY_LIMIT:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily extraction limit reached. Please try again tomorrow.",
        )

    start = time_mod.monotonic()
    items_returned = 0
    success = False

    try:
        items = extract_deadlines(
            text=payload.text,
            today=today_kolkata,
            timezone="Asia/Kolkata",
        )
        items_returned = len(items)
        success = True
        return ExtractResponse(deadlines=items)
    except AIRateLimitError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="The AI service is busy. Try again in a minute, or add the deadline manually.",
        ) from exc
    except AIOutputError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not extract structured deadlines. Please try again or add the deadline manually.",
        ) from exc
    except AIProviderError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI service is temporarily unavailable. Please try again or add the deadline manually.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI service is temporarily unavailable. Please try again or add the deadline manually.",
        ) from exc
    finally:
        latency_ms = max(0, int((time_mod.monotonic() - start) * 1000))
        log_entry = ExtractionLog(
            user_id=current_user.id,
            input_length=len(payload.text),
            items_returned=items_returned,
            success=success,
            latency_ms=latency_ms,
        )
        db.add(log_entry)
        db.commit()
