from datetime import date, datetime, time, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.config import APP_TZ
from app.database import get_db
from app.ics_export import build_ics_calendar
from app.models import Deadline, User
from app.schemas import (
    DeadlineCategory,
    DeadlineResponse,
    DeadlinesCreateRequest,
    DeadlineStatus,
    DeadlineUpdateRequest,
    GroupedDeadlinesResponse,
)

router = APIRouter(prefix="/deadlines", tags=["deadlines"])


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _compute_due_at_and_all_day(due_date: date, due_time: str | None) -> tuple[datetime, bool]:
    if due_time is None:
        local_dt = datetime.combine(due_date, time(23, 59), tzinfo=APP_TZ)
        return local_dt.astimezone(timezone.utc), True

    hour_str, minute_str = due_time.split(":")
    local_dt = datetime.combine(due_date, time(int(hour_str), int(minute_str)), tzinfo=APP_TZ)
    return local_dt.astimezone(timezone.utc), False


@router.post("", response_model=list[DeadlineResponse], status_code=status.HTTP_201_CREATED)
def create_deadlines(
    payload: DeadlinesCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Deadline]:
    existing_rows = db.scalars(
        select(Deadline).where(Deadline.user_id == current_user.id)
    ).all()
    seen_keys = {(row.title, _ensure_utc(row.due_at)) for row in existing_rows}

    created: list[Deadline] = []
    for item in payload.items:
        due_at_utc, all_day = _compute_due_at_and_all_day(item.due_date, item.due_time)
        dedupe_key = (item.title, due_at_utc)
        if dedupe_key in seen_keys:
            continue

        seen_keys.add(dedupe_key)
        deadline = Deadline(
            user_id=current_user.id,
            title=item.title,
            due_at=due_at_utc,
            all_day=all_day,
            category=item.category,
            priority=item.priority,
            status="open",
            notes=item.notes,
        )
        db.add(deadline)
        created.append(deadline)

    db.commit()
    for deadline in created:
        db.refresh(deadline)
    return created


@router.get("", response_model=GroupedDeadlinesResponse)
def list_deadlines(
    status_filter: DeadlineStatus | None = Query(default=None, alias="status"),
    category: DeadlineCategory | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupedDeadlinesResponse:
    target_status = status_filter or "open"
    query = select(Deadline).where(
        Deadline.user_id == current_user.id,
        Deadline.status == target_status,
    )
    if category is not None:
        query = query.where(Deadline.category == category)

    rows = db.scalars(query.order_by(Deadline.due_at.asc()).limit(limit)).all()

    if target_status == "done":
        return GroupedDeadlinesResponse(
            overdue=[],
            today=[],
            this_week=[],
            later=[],
            done=[DeadlineResponse.model_validate(row) for row in rows],
        )

    now_utc = datetime.now(timezone.utc)
    today_local = now_utc.astimezone(APP_TZ).date()
    end_of_week_local = today_local + timedelta(days=(6 - today_local.weekday()))

    overdue: list[DeadlineResponse] = []
    today_group: list[DeadlineResponse] = []
    this_week: list[DeadlineResponse] = []
    later: list[DeadlineResponse] = []

    for row in rows:
        due_utc = _ensure_utc(row.due_at)
        due_local_date = due_utc.astimezone(APP_TZ).date()
        serialized = DeadlineResponse.model_validate(row)

        if due_utc < now_utc:
            overdue.append(serialized)
        elif due_local_date == today_local:
            today_group.append(serialized)
        elif due_local_date <= end_of_week_local:
            this_week.append(serialized)
        else:
            later.append(serialized)

    return GroupedDeadlinesResponse(
        overdue=overdue,
        today=today_group,
        this_week=this_week,
        later=later,
        done=[],
    )


@router.get("/export.ics")
def export_ics(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    open_deadlines = db.scalars(
        select(Deadline)
        .where(Deadline.user_id == current_user.id, Deadline.status == "open")
        .order_by(Deadline.due_at.asc())
    ).all()
    ics_bytes = build_ics_calendar(list(open_deadlines))
    return Response(
        content=ics_bytes,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="duewise-deadlines.ics"'},
    )


@router.patch("/{deadline_id}", response_model=DeadlineResponse)
def update_deadline(
    deadline_id: int,
    payload: DeadlineUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Deadline:
    deadline = db.scalar(
        select(Deadline).where(
            Deadline.id == deadline_id,
            Deadline.user_id == current_user.id,
        )
    )
    if deadline is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deadline not found.")

    fields_set = payload.model_fields_set
    if "title" in fields_set and payload.title is not None:
        deadline.title = payload.title
    if "category" in fields_set and payload.category is not None:
        deadline.category = payload.category
    if "priority" in fields_set and payload.priority is not None:
        deadline.priority = payload.priority
    if "status" in fields_set and payload.status is not None:
        deadline.status = payload.status
    if "notes" in fields_set:
        deadline.notes = payload.notes

    if "due_date" in fields_set or "due_time" in fields_set:
        current_local_dt = _ensure_utc(deadline.due_at).astimezone(APP_TZ)
        new_date = payload.due_date if "due_date" in fields_set else current_local_dt.date()
        if "due_time" in fields_set:
            new_time = payload.due_time
        else:
            new_time = None if deadline.all_day else current_local_dt.strftime("%H:%M")

        deadline.due_at, deadline.all_day = _compute_due_at_and_all_day(new_date, new_time)

    db.commit()
    db.refresh(deadline)
    return deadline


@router.delete("/{deadline_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_deadline(
    deadline_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    deadline = db.scalar(
        select(Deadline).where(
            Deadline.id == deadline_id,
            Deadline.user_id == current_user.id,
        )
    )
    if deadline is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deadline not found.")

    db.delete(deadline)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
