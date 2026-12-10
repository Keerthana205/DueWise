from functools import lru_cache
from zoneinfo import ZoneInfo
from pydantic import ValidationError, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

APP_TIMEZONE = "Asia/Kolkata"
APP_TZ = ZoneInfo(APP_TIMEZONE)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    DATABASE_URL: str = "sqlite:///./duewise.db"
    SECRET_KEY: str
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    CORS_ORIGINS: str = "http://localhost:5500,http://127.0.0.1:5500"
    AI_PROVIDER: str = "gemini"
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = ""
    EXTRACTION_DAILY_LIMIT: int = 30
    GLOBAL_DAILY_AI_LIMIT: int = 300
    MAX_NEW_USERS_PER_DAY: int = 50

    @field_validator("SECRET_KEY")
    @classmethod
    def secret_key_must_not_be_empty(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("SECRET_KEY must not be empty.")
        return v

    @property
    def cors_origins_list(self) -> list[str]:
        origins: list[str] = []
        for raw in self.CORS_ORIGINS.split(","):
            cleaned = raw.strip().rstrip("/")
            if cleaned:
                origins.append(cleaned)
        return origins


@lru_cache
def get_settings() -> Settings:
    try:
        return Settings()
    except ValidationError as exc:
        raise RuntimeError(
            "Invalid or missing configuration: SECRET_KEY environment variable is required."
        ) from exc
