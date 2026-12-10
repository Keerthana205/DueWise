import time as time_mod
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.ai_provider import AIOutputError, AIProviderError, AIRateLimitError, extract_deadlines
from app.auth import get_current_user
from app.config import APP_TIMEZONE
from app.database import get_db
from app.models import User
from app.rate_limit import (
    AI_INVALID_OUTPUT_MESSAGE,
    AI_UNAVAILABLE_MESSAGE,
    PROVIDER_BUSY_MESSAGE,
    enforce_ai_rate_limits,
    get_user_daily_usage,
    log_ai_attempt,
)
from app.schemas import ExtractRequest, ExtractResponse, UsageResponse

router = APIRouter(tags=["extract"])


@router.get("/usage", response_model=UsageResponse)
def get_usage(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UsageResponse:
    used_today, daily_limit, _now_local = get_user_daily_usage(db=db, user_id=current_user.id)
    return UsageResponse(used=used_today, limit=daily_limit)


@router.post("/extract", response_model=ExtractResponse)
def extract(
    payload: ExtractRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExtractResponse:
    now_local = enforce_ai_rate_limits(db=db, user_id=current_user.id)
    today_local = now_local.date()

    start = time_mod.monotonic()
    items_returned = 0
    success = False

    try:
        items = extract_deadlines(
            text=payload.text,
            today=today_local,
            timezone=APP_TIMEZONE,
        )
        items_returned = len(items)
        success = True
        return ExtractResponse(deadlines=items)
    except AIRateLimitError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=PROVIDER_BUSY_MESSAGE,
        ) from exc
    except AIOutputError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=AI_INVALID_OUTPUT_MESSAGE,
        ) from exc
    except AIProviderError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=AI_UNAVAILABLE_MESSAGE,
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=AI_UNAVAILABLE_MESSAGE,
        ) from exc
    finally:
        log_ai_attempt(
            db=db,
            user_id=current_user.id,
            input_length=len(payload.text),
            items_returned=items_returned,
            success=success,
            start_monotonic=start,
        )
