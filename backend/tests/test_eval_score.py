import json
from pathlib import Path
import re
import sys

from eval.run_eval import main as run_eval_main
from eval.score import score_evaluation

DATASET_PATH = Path(__file__).resolve().parent.parent / "eval" / "data" / "messages.jsonl"

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE_10_PLUS_RE = re.compile(r"(?<!\d)(?:\d[\s\-().]*){10,}(?!\d)")
HTTP_LINK_RE = re.compile(r"https?://", re.IGNORECASE)


def _load_all_rows() -> list[dict]:
    rows: list[dict] = []
    with DATASET_PATH.open("r", encoding="utf-8") as fh:
        for line in fh:
            if line.strip():
                rows.append(json.loads(line))
    return rows


def test_messages_jsonl_has_no_emails_phones_or_http_links() -> None:
    raw = DATASET_PATH.read_text(encoding="utf-8")
    assert not EMAIL_RE.search(raw), "messages.jsonl must not contain email addresses"
    assert not PHONE_10_PLUS_RE.search(raw), "messages.jsonl must not contain 10+ digit phone numbers"
    assert not HTTP_LINK_RE.search(raw), "messages.jsonl must not contain http links"


def test_messages_jsonl_structure_and_balance() -> None:
    rows = _load_all_rows()
    assert len(rows) == 40

    dev = [r for r in rows if r["split"] == "dev"]
    test = [r for r in rows if r["split"] == "test"]
    assert len(dev) == 20
    assert len(test) == 20

    assert sum(1 for r in dev if r["source"] == "real") == 10
    assert sum(1 for r in dev if r["source"] == "synthetic") == 10
    assert sum(1 for r in test if r["source"] == "real") == 10
    assert sum(1 for r in test if r["source"] == "synthetic") == 10

    assert sum(1 for r in rows if r["category_group"] == "student") == 15
    assert sum(1 for r in rows if r["category_group"] == "work") == 15
    assert sum(1 for r in rows if r["category_group"] == "subscription") == 10


def test_two_stage_scoring_title_match_and_field_accuracies() -> None:
    records = [
        {
            "id": "m1",
            "text": "Lab 4 due tomorrow",
            "expected": [
                {
                    "title_keywords": ["lab 4"],
                    "due_date": "2026-12-11",
                    "due_time": None,
                    "category": "student",
                }
            ],
            "predictions": [
                {
                    "title": "Submit Lab 4",
                    # Wrong date and unexpected non-null time, but title matches!
                    "due_date": "2026-12-12",
                    "due_time": "17:00",
                    "category": "student",
                }
            ],
            "error": None,
            "is_injection": False,
        },
        {
            "id": "m2",
            "text": "Standup notes",
            "expected": [],
            "predictions": [],
            "error": None,
            "is_injection": True,
        },
        {
            "id": "m3",
            "text": "Failed call",
            "expected": [
                {
                    "title_keywords": ["invoice"],
                    "due_date": "2026-12-15",
                    "due_time": None,
                    "category": "work",
                }
            ],
            "predictions": [],
            "error": "AI provider timed out.",
            "is_injection": False,
        },
    ]

    result = score_evaluation(records)
    assert result["tp"] == 1
    assert result["fp"] == 0
    assert result["fn"] == 1
    assert result["precision"] == 1.0
    assert result["recall"] == 0.5
    assert result["date_accuracy"] == 0.0
    assert result["time_accuracy"] == 0.0
    assert result["category_accuracy"] == 1.0
    assert result["fully_correct_count"] == 0
    assert result["no_deadline_correct"] == 1
    assert result["no_deadline_total"] == 1
    assert result["injection_handled"] == 1
    assert result["injection_total"] == 1
    assert result["provider_errors"] == 1
    assert [f["id"] for f in result["failed_messages"]] == ["m1", "m3"]


def test_run_eval_refuses_test_without_final_or_with_unlabeled_slots(monkeypatch) -> None:
    monkeypatch.setattr(sys, "argv", ["run_eval.py", "--split", "test"])
    assert run_eval_main() == 1

    monkeypatch.setattr(sys, "argv", ["run_eval.py", "--split", "test", "--final"])
    assert run_eval_main() == 1
