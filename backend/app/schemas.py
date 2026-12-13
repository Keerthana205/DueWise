from datetime import date, datetime, timezone
import re
from typing import Annotated, Literal
from pydantic import BaseModel, BeforeValidator, ConfigDict, EmailStr, Field, field_validator


def _normalize_email(value: object) -> object:
    if isinstance(value, str):
        return value.strip().lower()
    return value


def _truncate_str(max_len: int):
    def _validator(value: object) -> object:
        if isinstance(value, str):
            return value.strip()[:max_len]
        return value

    return _validator


def _normalize_due_time(value: object) -> object:
    if value is None or value == "":
        return None
    if isinstance(value, str):
        cleaned = value.strip()
        if re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", cleaned):
            return cleaned
        return None
    return None


def _ensure_utc(value: object) -> object:
    if isinstance(value, datetime) and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _validate_strict_due_time(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", cleaned):
        raise ValueError("due_time must be in HH:MM 24-hour format.")
    return cleaned


NormalizedEmail = Annotated[EmailStr, BeforeValidator(_normalize_email)]
UtcDateTime = Annotated[datetime, BeforeValidator(_ensure_utc)]
DeadlineCategory = Literal["student", "work", "subscription", "other"]
DeadlinePriority = Literal["low", "medium", "high"]
DeadlineStatus = Literal["open", "done"]


class RegisterRequest(BaseModel):
    email: NormalizedEmail
    password: str
    confirm_adult: bool

    @field_validator("confirm_adult")
    @classmethod
    def validate_confirm_adult(cls, value: bool) -> bool:
        if value is not True:
            raise ValueError("You must confirm you are 18 or older to create an account.")
        return value

    @field_validator("password")
    @classmethod
    def validate_password_bounds(cls, value: str) -> str:
        if len(value) < 8:
            raise ValueError("Password must be at least 8 characters long.")
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Password must not exceed 72 bytes.")
        return value


class LoginRequest(BaseModel):
    email: NormalizedEmail
    password: str


class DeleteAccountRequest(BaseModel):
    password: str = Field(min_length=1)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    created_at: UtcDateTime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class HealthResponse(BaseModel):
    status: str


class ExtractRequest(BaseModel):
    text: str

    @field_validator("text")
    @classmethod
    def validate_text_length(cls, value: str) -> str:
        if len(value) > 2000:
            raise ValueError("Text must not exceed 2000 characters.")
        if not value.strip():
            raise ValueError("Text must not be empty.")
        return value


class ExtractedDeadline(BaseModel):
    title: Annotated[str, BeforeValidator(_truncate_str(120))] = Field(min_length=1, max_length=120)
    due_date: date
    due_time: Annotated[str | None, BeforeValidator(_normalize_due_time)] = None
    category: DeadlineCategory
    priority: DeadlinePriority
    confidence: float = Field(ge=0.0, le=1.0)
    source_snippet: Annotated[str, BeforeValidator(_truncate_str(200))] = Field(max_length=200)


class ExtractResponse(BaseModel):
    deadlines: list[ExtractedDeadline]


class DeadlineCreateItem(BaseModel):
    title: str
    due_date: date
    due_time: str | None = None
    category: DeadlineCategory
    priority: DeadlinePriority = "medium"
    notes: str | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Title must not be blank.")
        if len(cleaned) > 120:
            raise ValueError("Title must not exceed 120 characters.")
        return cleaned

    @field_validator("due_time")
    @classmethod
    def validate_due_time(cls, value: str | None) -> str | None:
        return _validate_strict_due_time(value)

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if len(cleaned) > 500:
            raise ValueError("Notes must not exceed 500 characters.")
        return cleaned


class DeadlinesCreateRequest(BaseModel):
    items: list[DeadlineCreateItem] = Field(min_length=1, max_length=10)


class DeadlineUpdateRequest(BaseModel):
    title: str | None = None
    due_date: date | None = None
    due_time: str | None = None
    category: DeadlineCategory | None = None
    priority: DeadlinePriority | None = None
    status: DeadlineStatus | None = None
    notes: str | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Title must not be null.")
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Title must not be blank.")
        if len(cleaned) > 120:
            raise ValueError("Title must not exceed 120 characters.")
        return cleaned

    @field_validator("due_date")
    @classmethod
    def validate_due_date(cls, value: date | None) -> date | None:
        if value is None:
            raise ValueError("due_date must not be null.")
        return value

    @field_validator("due_time")
    @classmethod
    def validate_due_time(cls, value: str | None) -> str | None:
        return _validate_strict_due_time(value)

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if len(cleaned) > 500:
            raise ValueError("Notes must not exceed 500 characters.")
        return cleaned


class DeadlineResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    due_at: UtcDateTime
    all_day: bool
    category: DeadlineCategory
    priority: DeadlinePriority
    status: DeadlineStatus
    notes: str | None
    created_at: UtcDateTime
    updated_at: UtcDateTime


class GroupedDeadlinesResponse(BaseModel):
    overdue: list[DeadlineResponse]
    today: list[DeadlineResponse]
    this_week: list[DeadlineResponse]
    later: list[DeadlineResponse]
    done: list[DeadlineResponse] = []


class SummaryResponse(BaseModel):
    items: list[str]


class UsageResponse(BaseModel):
    used: int
    limit: int
