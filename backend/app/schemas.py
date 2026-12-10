from datetime import date, datetime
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


NormalizedEmail = Annotated[EmailStr, BeforeValidator(_normalize_email)]
DeadlineCategory = Literal["student", "work", "subscription", "other"]
DeadlinePriority = Literal["low", "medium", "high"]


class RegisterRequest(BaseModel):
    email: NormalizedEmail
    password: str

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


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    created_at: datetime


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
