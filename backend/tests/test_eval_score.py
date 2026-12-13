import json
from pathlib import Path
import re
import sys

from app.ai_provider import AIOutputError, AIRateLimitError
from app.config import get_settings
from app.schemas import ExtractedDeadline
import eval.run_eval as run_eval_mod
from eval.run_eval import main as run_eval_main
from eval.score import score_evaluation
from scripts.label_real_message import label_next_slot

DATASET_PATH = Path(__file__).resolve().parent.parent / "eval" / "data" / "messages.jsonl"
REAL_DATASET_PATH = Path(__file__).resolve().parent.parent / "eval" / "data" / "real_messages.jsonl"

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE_10_PLUS_RE = re.compile(r"(?<!\d)(?:\d[\s\-().]*){10,}(?!\d)")
HTTP_LINK_RE = re.compile(r"https?://", re.IGNORECASE)


def _load_all_rows(path: Path = DATASET_PATH) -> list[dict]:
    rows: list[dict] = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            if line.strip():
                rows.append(json.loads(line))
    return rows


def test_messages_jsonl_has_no_emails_phones_or_http_links() -> None:
    for path in (DATASET_PATH, REAL_DATASET_PATH):
        if not path.is_file():
            continue
        raw = path.read_text(encoding="utf-8")
        assert not EMAIL_RE.search(raw), f"{path.name} must not contain email addresses"
        assert not PHONE_10_PLUS_RE.search(raw), f"{path.name} must not contain 10+ digit phone numbers"
        assert not HTTP_LINK_RE.search(raw), f"{path.name} must not contain http links"


def test_messages_jsonl_structure_and_balance() -> None:
    rows = _load_all_rows(DATASET_PATH)
    assert len(rows) == 40
    assert all(r["source"] == "synthetic" for r in rows)

    dev = [r for r in rows if r["split"] == "dev"]
    test = [r for r in rows if r["split"] == "test"]
    assert len(dev) == 20
    assert len(test) == 20
    assert sum(1 for r in dev if r["category_group"] == "student") == 8
    assert sum(1 for r in dev if r["category_group"] == "work") == 7
    assert sum(1 for r in dev if r["category_group"] == "subscription") == 5
    assert sum(1 for r in test if r["category_group"] == "student") == 7
    assert sum(1 for r in test if r["category_group"] == "work") == 8
    assert sum(1 for r in test if r["category_group"] == "subscription") == 5

    if REAL_DATASET_PATH.is_file():
        real_rows = _load_all_rows(REAL_DATASET_PATH)
        assert len(real_rows) == 20
        assert all(r["source"] == "real" for r in real_rows)
        all_rows = rows + real_rows
        assert sum(1 for r in all_rows if r["category_group"] == "student") == 22
        assert sum(1 for r in all_rows if r["category_group"] == "work") == 23
        assert sum(1 for r in all_rows if r["category_group"] == "subscription") == 15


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
    assert result["expected_total"] == 2
    assert result["tp"] == 1
    assert result["fp"] == 0
    assert result["fn"] == 1
    assert result["precision"] == 1.0
    assert result["recall"] == 0.5
    assert result["title_and_date_correct_count"] == 0
    assert result["title_and_date_accuracy"] == 0.0
    assert result["date_accuracy"] == 0.0
    assert result["time_accuracy"] == 0.0
    assert result["category_accuracy"] == 0.5
    assert result["fully_correct_count"] == 0
    assert result["fully_correct_accuracy"] == 0.0
    assert result["no_deadline_correct"] == 1
    assert result["no_deadline_total"] == 1
    assert result["injection_handled"] == 1
    assert result["injection_total"] == 1
    assert result["provider_errors"] == 1
    assert [f["id"] for f in result["failed_messages"]] == ["m1", "m3"]

    # Verify missed deadlines lower title_and_date, date, time, category, and fully_correct rates.
    partial_records = [
        {
            "id": "p1",
            "text": "Lab due Dec 12 and Exam due Dec 15",
            "expected": [
                {"title_keywords": ["lab"], "due_date": "2026-12-12", "due_time": None, "category": "student"},
                {"title_keywords": ["exam"], "due_date": "2026-12-15", "due_time": None, "category": "student"},
            ],
            "predictions": [
                {"title": "Lab", "due_date": "2026-12-12", "due_time": None, "category": "student"},
            ],
            "error": None,
            "is_injection": False,
        }
    ]
    partial = score_evaluation(partial_records)
    assert partial["expected_total"] == 2
    assert partial["title_and_date_correct_count"] == 1
    assert partial["title_and_date_accuracy"] == 0.5
    assert partial["date_accuracy"] == 0.5
    assert partial["time_accuracy"] == 0.5
    assert partial["category_accuracy"] == 0.5
    assert partial["fully_correct_accuracy"] == 0.5


def test_run_eval_refuses_test_without_final_or_with_unlabeled_slots(monkeypatch, tmp_path: Path) -> None:
    dataset_file = tmp_path / "messages.jsonl"
    dataset_file.write_text(
        json.dumps(
            {
                "id": "test-unlabeled",
                "split": "test",
                "source": "synthetic",
                "today": "2026-12-12",
                "text": "Submit report tomorrow",
                "needs_label": True,
                "expected": [],
            }
        )
        + "\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(run_eval_mod, "DATASET_PATH", dataset_file)
    monkeypatch.setattr(run_eval_mod, "REAL_DATASET_PATH", tmp_path / "missing_real.jsonl")

    def _fail_if_called(*_args, **_kwargs):
        raise AssertionError("extract_deadlines should not be called")

    monkeypatch.setattr(run_eval_mod, "extract_deadlines", _fail_if_called)

    monkeypatch.setattr(sys, "argv", ["run_eval.py", "--split", "test"])
    assert run_eval_main() == 1

    monkeypatch.setattr(sys, "argv", ["run_eval.py", "--split", "test", "--final"])
    assert run_eval_main() == 1


def test_run_eval_final_fails_and_skips_writing_on_provider_errors(monkeypatch, tmp_path: Path) -> None:
    dataset_file = tmp_path / "messages.jsonl"
    rows = [
        {
            "id": "test-01",
            "split": "test",
            "source": "synthetic",
            "today": "2026-12-12",
            "text": "Submit report tomorrow",
            "needs_label": False,
            "expected": [],
        },
        {
            "id": "test-02",
            "split": "test",
            "source": "synthetic",
            "today": "2026-12-12",
            "text": "Team sync on Monday",
            "needs_label": False,
            "expected": [],
        },
    ]
    dataset_file.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    results_dir = tmp_path / "results"

    monkeypatch.setattr(run_eval_mod, "DATASET_PATH", dataset_file)
    monkeypatch.setattr(run_eval_mod, "REAL_DATASET_PATH", tmp_path / "missing_real.jsonl")
    monkeypatch.setattr(run_eval_mod, "RESULTS_DIR", results_dir)
    monkeypatch.setattr(run_eval_mod.time, "sleep", lambda _s: None)
    monkeypatch.setenv("GEMINI_API_KEY", "")
    get_settings.cache_clear()
    monkeypatch.setattr(sys, "argv", ["run_eval.py", "--split", "test", "--final"])

    try:
        rc = run_eval_main()
    finally:
        get_settings.cache_clear()

    assert rc != 0
    assert not results_dir.exists() or list(results_dir.glob("test-*.json")) == []


def test_label_real_message_updates_only_next_unlabeled_slot(tmp_path: Path) -> None:
    ds = tmp_path / "real_messages.jsonl"
    row1 = {"id": "dev-11", "split": "dev", "source": "synthetic", "needs_label": False, "category_group": "student", "today": "2026-12-10", "is_injection": False, "text": "Already done", "expected": []}
    row2 = {"id": "dev-12", "split": "dev", "source": "synthetic", "needs_label": True, "category_group": "student", "today": "2026-12-10", "is_injection": False, "text": "", "expected": []}
    row3 = {"id": "dev-13", "split": "dev", "source": "real", "needs_label": True, "category_group": "work", "today": "2026-12-10", "is_injection": False, "text": "", "expected": []}
    ds.write_text("\n".join(json.dumps(r) for r in (row1, row2, row3)) + "\n", encoding="utf-8")

    answers = iter([
        "Line 1",
        "Submit OS lab tomorrow 5pm",
        "",
        "2026-12-13",
        "os, lab",
        "2026-12-14",
        "17:00",
        "",
        "",
    ])
    printed: list[str] = []
    rc = label_next_slot(
        dataset_path=ds,
        input_fn=lambda _prompt: next(answers),
        print_fn=printed.append,
        today_default="2026-12-13",
    )
    assert rc == 0
    assert any("dev-12" in line and "student" in line for line in printed)

    lines = ds.read_text(encoding="utf-8").splitlines()
    assert json.loads(lines[0]) == row1
    assert json.loads(lines[2]) == row3
    updated = json.loads(lines[1])
    assert updated["id"] == "dev-12"
    assert updated["needs_label"] is False
    assert updated["source"] == "real"
    assert updated["today"] == "2026-12-13"
    assert updated["text"] == "Line 1\nSubmit OS lab tomorrow 5pm"
    assert updated["expected"] == [
        {"title_keywords": ["os", "lab"], "due_date": "2026-12-14", "due_time": "17:00", "category": "student"}
    ]


def test_run_eval_retries_transient_errors_twice_then_succeeds(monkeypatch, tmp_path: Path) -> None:
    dataset_file = tmp_path / "messages.jsonl"
    rows = [
        {
            "id": "dev-retry",
            "split": "dev",
            "source": "synthetic",
            "today": "2026-12-12",
            "text": "Submit OS lab tomorrow 5pm",
            "needs_label": False,
            "expected": [
                {"title_keywords": ["os", "lab"], "due_date": "2026-12-13", "due_time": "17:00", "category": "student"}
            ],
        },
        {
            "id": "dev-output-err",
            "split": "dev",
            "source": "synthetic",
            "today": "2026-12-12",
            "text": "Invalid output message",
            "needs_label": False,
            "expected": [
                {"title_keywords": ["quiz"], "due_date": "2026-12-14", "due_time": None, "category": "student"}
            ],
        },
    ]
    dataset_file.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    results_dir = tmp_path / "results"

    sleeps: list[float] = []
    attempts_by_text: dict[str, int] = {}

    def _stub_extract(text: str, today, timezone: str):
        attempts_by_text[text] = attempts_by_text.get(text, 0) + 1
        if text == "Invalid output message":
            raise AIOutputError("bad json")
        if attempts_by_text[text] <= 2:
            raise AIRateLimitError("429 busy")
        return [
            ExtractedDeadline(
                title="OS lab",
                due_date="2026-12-13",
                due_time="17:00",
                category="student",
                priority="medium",
                confidence=0.95,
                source_snippet="tomorrow 5pm",
            )
        ]

    monkeypatch.setattr(run_eval_mod, "DATASET_PATH", dataset_file)
    monkeypatch.setattr(run_eval_mod, "REAL_DATASET_PATH", tmp_path / "missing_real.jsonl")
    monkeypatch.setattr(run_eval_mod, "RESULTS_DIR", results_dir)
    monkeypatch.setattr(run_eval_mod, "extract_deadlines", _stub_extract)
    monkeypatch.setattr(run_eval_mod.time, "sleep", lambda s: sleeps.append(s))
    monkeypatch.setattr(sys, "argv", ["run_eval.py", "--split", "dev"])

    rc = run_eval_main()
    assert rc == 0
    assert attempts_by_text["Submit OS lab tomorrow 5pm"] == 3
    assert attempts_by_text["Invalid output message"] == 1
    assert any(abs(s - 10.0) < 0.01 for s in sleeps)
    assert any(abs(s - 20.0) < 0.01 for s in sleeps)

    saved = json.loads(next(results_dir.glob("dev-*.json")).read_text(encoding="utf-8"))
    assert saved["requests_used"] == 4
    assert saved["metrics"]["provider_errors"] == 1
    assert saved["metrics"]["title_and_date_correct_count"] == 1
