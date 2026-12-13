from datetime import datetime, timezone
import json
import time as time_mod
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai_provider import AIOutputError, AIProviderError, AIRateLimitError, summarize_deadlines
from app.auth import get_current_user
from app.config import APP_TIMEZONE, APP_TZ
from app.database import get_db
from app.models import Deadline, User
from app.rate_limit import (
    AI_INVALID_OUTPUT_MESSAGE,
    AI_UNAVAILABLE_MESSAGE,
    PROVIDER_BUSY_MESSAGE,
    enforce_ai_rate_limits,
    log_ai_attempt,
)
from app.schemas import SummaryResponse

router = APIRouter(tags=["summary"])
NO_OPEN_DEADLINES_MESSAGE = "You have no open deadlines right now."


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


@router.post("/summary", response_model=SummaryResponse)
def summarize(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SummaryResponse:
    open_deadlines = db.scalars(
        select(Deadline)
        .where(Deadline.user_id == current_user.id, Deadline.status == "open")
        .order_by(Deadline.due_at.asc())
        .limit(30)
    ).all()

    if not open_deadlines:
        return SummaryResponse(items=[NO_OPEN_DEADLINES_MESSAGE])

    now_local = enforce_ai_rate_limits(db=db, user_id=current_user.id)

    summary_payload = [
        {
            "title": d.title,
            "due_date": _ensure_utc(d.due_at).astimezone(APP_TZ).date().isoformat(),
            "category": d.category,
        }
        for d in open_deadlines
    ]
    input_length = len(json.dumps(summary_payload, ensure_ascii=False))

    start = time_mod.monotonic()
    items_returned = 0
    success = False

    try:
        items = summarize_deadlines(
            items=summary_payload,
            today=now_local.date(),
            timezone=APP_TIMEZONE,
        )
        items_returned = len(items)
        success = True
        return SummaryResponse(items=items)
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
            input_length=input_length,
            items_returned=items_returned,
            success=success,
            start_monotonic=start,
        )
