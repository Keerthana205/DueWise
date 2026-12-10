"""One-time database table initialization script using DATABASE_URL.

Usage (from backend/):
    python scripts/init_db.py
"""

from pathlib import Path
import sys

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

load_dotenv(BACKEND_DIR.parent / ".env")
load_dotenv(BACKEND_DIR / ".env")

import app.models  # noqa: E402, F401
from app.database import Base, engine  # noqa: E402


def init_db(target_engine=None) -> None:
    Base.metadata.create_all(bind=target_engine or engine, checkfirst=True)


if __name__ == "__main__":
    init_db()
    print("Database tables initialized.")
