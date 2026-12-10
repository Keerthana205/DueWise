"""Manual script to test deadline extraction against the real configured AI provider.

Usage (from backend/):
    python scripts/try_extract.py path/to/message.txt
"""

from datetime import datetime
import json
from pathlib import Path
import sys
from zoneinfo import ZoneInfo

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

load_dotenv(BACKEND_DIR.parent / ".env")
load_dotenv(BACKEND_DIR / ".env")

from app.ai_provider import AIOutputError, AIProviderError, extract_deadlines  # noqa: E402


def main() -> int:
    if len(sys.argv) != 2:
        print("Usage: python scripts/try_extract.py <message_file>")
        return 1

    message_path = Path(sys.argv[1])
    if not message_path.is_file():
        print(f"File not found: {message_path}")
        return 1

    text = message_path.read_text(encoding="utf-8")
    today_kolkata = datetime.now(ZoneInfo("Asia/Kolkata")).date()

    try:
        items = extract_deadlines(text=text, today=today_kolkata, timezone="Asia/Kolkata")
    except (AIProviderError, AIOutputError) as exc:
        print(f"Extraction failed: {exc}")
        return 1

    print(json.dumps([item.model_dump(mode="json") for item in items], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
