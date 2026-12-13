"""Interactive helper to label the next unlabeled slot in real_messages.jsonl.

Usage (from backend/):
    python scripts/label_real_message.py
"""

import argparse
from collections.abc import Callable
from datetime import date, datetime
import json
import os
from pathlib import Path
import re
import tempfile
from zoneinfo import ZoneInfo

BACKEND_DIR = Path(__file__).resolve().parent.parent
DEFAULT_REAL_DATASET_PATH = BACKEND_DIR / "eval" / "data" / "real_messages.jsonl"
KOLKATA_TZ = ZoneInfo("Asia/Kolkata")
VALID_CATEGORIES = ("student", "work", "subscription", "other")


def _today_kolkata_iso() -> str:
    return datetime.now(KOLKATA_TZ).date().isoformat()


def _is_valid_iso_date(val: str) -> bool:
    try:
        date.fromisoformat(val)
        return True
    except ValueError:
        return False


def _is_valid_time_24(val: str) -> bool:
    return bool(re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", val))


def _read_multiline(input_fn: Callable[[str], str], print_fn: Callable[[str], None]) -> str:
    while True:
        print_fn("Paste message text (end with an empty line):")
        lines: list[str] = []
        while True:
            line = input_fn("")
            if line == "":
                break
            lines.append(line)
        text = "\n".join(lines).strip()
        if text:
            return text
        print_fn("Message text cannot be empty. Please try again.")


def _prompt_today(
    input_fn: Callable[[str], str],
    print_fn: Callable[[str], None],
    default_today: str,
) -> str:
    while True:
        raw = input_fn(f'Today date YYYY-MM-DD [{default_today}]: ').strip()
        chosen = raw or default_today
        if _is_valid_iso_date(chosen):
            return chosen
        print_fn("Invalid date. Use YYYY-MM-DD format.")


def _prompt_expected_deadlines(
    input_fn: Callable[[str], str],
    print_fn: Callable[[str], None],
    default_category: str,
) -> list[dict]:
    expected: list[dict] = []
    fallback_cat = default_category if default_category in VALID_CATEGORIES else "other"

    while True:
        raw_kw = input_fn(
            f"Deadline #{len(expected) + 1} title keywords (comma-separated, or empty to finish): "
        ).strip()
        if not raw_kw:
            break
        keywords = [kw.strip() for kw in raw_kw.split(",") if kw.strip()]
        if not keywords:
            print_fn("Enter at least one keyword, or press Enter to finish.")
            continue

        while True:
            due_date = input_fn("  due_date (YYYY-MM-DD): ").strip()
            if _is_valid_iso_date(due_date):
                break
            print_fn("  Invalid date. Use YYYY-MM-DD format.")

        while True:
            raw_time = input_fn("  due_time (HH:MM 24h, optional - press Enter for all-day): ").strip()
            if not raw_time:
                due_time: str | None = None
                break
            if _is_valid_time_24(raw_time):
                due_time = raw_time
                break
            print_fn("  Invalid time. Use HH:MM (00:00-23:59) or leave blank.")

        while True:
            raw_cat = input_fn(
                f"  category ({'/'.join(VALID_CATEGORIES)}) [{fallback_cat}]: "
            ).strip().lower()
            category = raw_cat or fallback_cat
            if category in VALID_CATEGORIES:
                break
            print_fn(f"  Invalid category. Choose one of: {', '.join(VALID_CATEGORIES)}.")

        expected.append(
            {
                "title_keywords": keywords,
                "due_date": due_date,
                "due_time": due_time,
                "category": category,
            }
        )

    return expected


def label_next_slot(
    dataset_path: Path = DEFAULT_REAL_DATASET_PATH,
    input_fn: Callable[[str], str] = input,
    print_fn: Callable[[str], None] = print,
    today_default: str | None = None,
) -> int:
    if not dataset_path.is_file():
        print_fn(f"Dataset file not found: {dataset_path}")
        return 1

    raw_lines = dataset_path.read_text(encoding="utf-8").splitlines()
    target_idx: int | None = None
    target_row: dict | None = None

    for idx, line in enumerate(raw_lines):
        stripped = line.strip()
        if not stripped:
            continue
        row = json.loads(stripped)
        if row.get("needs_label"):
            target_idx = idx
            target_row = row
            break

    if target_idx is None or target_row is None:
        print_fn("All slots in real_messages.jsonl are already labeled.")
        return 0

    print_fn(
        f"Next unlabeled slot: id={target_row.get('id')} | "
        f"category_group={target_row.get('category_group')} | split={target_row.get('split')}"
    )

    text = _read_multiline(input_fn, print_fn)
    today_val = _prompt_today(input_fn, print_fn, today_default or _today_kolkata_iso())
    expected = _prompt_expected_deadlines(
        input_fn,
        print_fn,
        str(target_row.get("category_group") or "other"),
    )

    updated_row = dict(target_row)
    updated_row["text"] = text
    updated_row["today"] = today_val
    updated_row["expected"] = expected
    updated_row["needs_label"] = False
    updated_row["source"] = "real"

    raw_lines[target_idx] = json.dumps(updated_row, ensure_ascii=False)
    new_content = "\n".join(raw_lines) + "\n"

    fd, tmp_name = tempfile.mkstemp(
        dir=str(dataset_path.parent),
        prefix=".real_messages_",
        suffix=".tmp",
    )
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as tmp_fh:
            tmp_fh.write(new_content)
        os.replace(tmp_name, dataset_path)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise

    print_fn(f"Saved label for {updated_row.get('id')} ({len(expected)} expected deadline(s)).")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Label the next real_messages.jsonl slot.")
    parser.add_argument(
        "--path",
        type=Path,
        default=DEFAULT_REAL_DATASET_PATH,
        help="Path to real_messages.jsonl",
    )
    args = parser.parse_args()
    return label_next_slot(dataset_path=args.path)


if __name__ == "__main__":
    raise SystemExit(main())
