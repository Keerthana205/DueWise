"""Evaluation runner for DueWise deadline extraction.

Evaluation rule: tune the prompt only on dev; run test only at the end with --final.

Usage (from backend/):
    python eval/run_eval.py --split dev
    python eval/run_eval.py --split test --final
"""

import argparse
from datetime import date, datetime, timezone
import hashlib
import json
from pathlib import Path
import sys
import time

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

load_dotenv(BACKEND_DIR.parent / ".env")
load_dotenv(BACKEND_DIR / ".env")

from app.ai_provider import (  # noqa: E402
    AIOutputError,
    AIProviderError,
    AIRateLimitError,
    SYSTEM_PROMPT,
    extract_deadlines,
)
from app.config import APP_TIMEZONE, get_settings  # noqa: E402
from eval.score import score_evaluation  # noqa: E402

DATASET_PATH = BACKEND_DIR / "eval" / "data" / "messages.jsonl"
REAL_DATASET_PATH = BACKEND_DIR / "eval" / "data" / "real_messages.jsonl"
RESULTS_DIR = BACKEND_DIR / "eval" / "results"
MIN_INTERVAL_SECONDS = 6.2  # <= 10 requests per minute
RETRY_BACKOFFS = (10.0, 20.0)  # up to 3 total attempts per message


def _load_dataset(split: str) -> list[dict]:
    rows: list[dict] = []
    for path in (DATASET_PATH, REAL_DATASET_PATH):
        if not path.is_file():
            continue
        with path.open("r", encoding="utf-8") as fh:
            for line in fh:
                stripped = line.strip()
                if not stripped:
                    continue
                item = json.loads(stripped)
                if item.get("split") == split:
                    rows.append(item)
    return rows


def _format_pct(value: float | None) -> str:
    if value is None:
        return "N/A"
    return f"{value * 100:.1f}%"


def main() -> int:
    parser = argparse.ArgumentParser(description="Run DueWise extraction evaluation.")
    parser.add_argument("--split", choices=["dev", "test"], required=True)
    parser.add_argument(
        "--final",
        action="store_true",
        help="Required when running --split test (run test only at the end).",
    )
    args = parser.parse_args()

    if args.split == "test" and not args.final:
        print("Error: --split test requires --final. Tune the prompt only on dev; run test only at the end.")
        return 1

    split_rows = _load_dataset(args.split)
    unlabeled = [r["id"] for r in split_rows if r.get("needs_label")]

    if args.split == "test" and unlabeled:
        print(
            f"Error: {len(unlabeled)} test slots still have needs_label=true ({', '.join(unlabeled)}). "
            "Fill all real test labels before running --split test --final."
        )
        return 1

    eval_rows = [r for r in split_rows if not r.get("needs_label")]
    if unlabeled:
        print(f"Skipping {len(unlabeled)} unlabeled dev slots: {', '.join(unlabeled)}")

    if not eval_rows:
        print("No labeled messages to evaluate.")
        return 1

    settings = get_settings()
    prompt_hash = hashlib.sha256(SYSTEM_PROMPT.encode("utf-8")).hexdigest()

    records: list[dict] = []
    requests_used = 0
    total = len(eval_rows)
    last_request_at: float | None = None

    for idx, row in enumerate(eval_rows, start=1):
        msg_id = row["id"]
        today_date = date.fromisoformat(row["today"])
        text = row["text"]
        print(f"[{idx}/{total}] Evaluating {msg_id}...", flush=True)

        predictions: list[dict] = []
        error_msg: str | None = None

        max_attempts = 1 + len(RETRY_BACKOFFS)
        for attempt_idx in range(max_attempts):
            if attempt_idx > 0:
                backoff = RETRY_BACKOFFS[attempt_idx - 1]
                elapsed = (
                    time.monotonic() - last_request_at if last_request_at is not None else backoff
                )
                wait_s = max(backoff, MIN_INTERVAL_SECONDS - elapsed)
                if wait_s > 0:
                    time.sleep(wait_s)
            elif last_request_at is not None:
                elapsed = time.monotonic() - last_request_at
                if elapsed < MIN_INTERVAL_SECONDS:
                    time.sleep(MIN_INTERVAL_SECONDS - elapsed)

            last_request_at = time.monotonic()
            requests_used += 1

            try:
                items = extract_deadlines(text=text, today=today_date, timezone=APP_TIMEZONE)
                predictions = [item.model_dump(mode="json") for item in items]
                error_msg = None
                break
            except AIOutputError as exc:
                error_msg = str(exc)
                break
            except (AIProviderError, AIRateLimitError) as exc:
                error_msg = str(exc)
                if attempt_idx + 1 < max_attempts:
                    print(
                        f"  Attempt {attempt_idx + 1} failed ({exc}); retrying in "
                        f"{int(RETRY_BACKOFFS[attempt_idx])}s...",
                        flush=True,
                    )

        records.append(
            {
                "id": msg_id,
                "text": text,
                "expected": row.get("expected") or [],
                "predictions": predictions,
                "error": error_msg,
                "is_injection": bool(row.get("is_injection", False)),
            }
        )

    report = score_evaluation(records)
    if args.final and report["provider_errors"] > 0:
        print(
            f"Error: {report['provider_errors']} provider error(s) occurred during --final run; "
            "results are not valid and were not saved."
        )
        return 1

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    out_path = RESULTS_DIR / f"{args.split}-{timestamp}.json"

    output_payload = {
        "split": args.split,
        "timestamp_utc": timestamp,
        "model_name": settings.GEMINI_MODEL,
        "system_prompt_sha256": prompt_hash,
        "requests_used": requests_used,
        "metrics": {
            k: v for k, v in report.items() if k not in {"failed_messages", "per_message"}
        },
        "failed_messages": report["failed_messages"],
        "per_message": report["per_message"],
    }
    out_path.write_text(json.dumps(output_payload, indent=2), encoding="utf-8")

    print("\n=== Evaluation Report ===")
    print(f"Split: {args.split} | Model: {settings.GEMINI_MODEL} | Requests used: {requests_used}")
    print(f"Prompt SHA-256: {prompt_hash}")
    print(
        f"Title Match -> TP: {report['tp']}, FP: {report['fp']}, FN: {report['fn']} | "
        f"Precision: {_format_pct(report['precision'])}, "
        f"Recall: {_format_pct(report['recall'])}, "
        f"F1: {_format_pct(report['f1'])}"
    )
    print(
        f"All Expected ({report['expected_total']}) -> "
        f"Title & Date: {report['title_and_date_correct_count']}/{report['expected_total']} "
        f"({_format_pct(report['title_and_date_accuracy'])}), "
        f"Date: {_format_pct(report['date_accuracy'])}, "
        f"Time: {_format_pct(report['time_accuracy'])}, "
        f"Category: {_format_pct(report['category_accuracy'])}, "
        f"Fully Correct: {report['fully_correct_count']}/{report['expected_total']} "
        f"({_format_pct(report['fully_correct_accuracy'])})"
    )
    if report["provider_errors"] > 0:
        answered_records = [r for r in records if r.get("error") is None]
        answered_report = score_evaluation(answered_records)
        print(
            f"On Answered ({answered_report['expected_total']}) -> "
            f"Title & Date: {answered_report['title_and_date_correct_count']}/{answered_report['expected_total']} "
            f"({_format_pct(answered_report['title_and_date_accuracy'])}), "
            f"Date: {_format_pct(answered_report['date_accuracy'])}, "
            f"Time: {_format_pct(answered_report['time_accuracy'])}, "
            f"Category: {_format_pct(answered_report['category_accuracy'])}, "
            f"Fully Correct: {answered_report['fully_correct_count']}/{answered_report['expected_total']} "
            f"({_format_pct(answered_report['fully_correct_accuracy'])}) "
            f"(excludes {report['provider_errors']} provider-error message(s))"
        )
    print(
        f"No-deadline accuracy: {report['no_deadline_correct']}/{report['no_deadline_total']} "
        f"({_format_pct(report['no_deadline_accuracy'])})"
    )
    print(f"Injection cases handled: {report['injection_handled']}/{report['injection_total']}")
    print(f"Provider errors: {report['provider_errors']}")
    print(f"Results saved to: {out_path}")

    provider_error_msgs = [f for f in report["failed_messages"] if f.get("error")]
    answer_fail_msgs = [f for f in report["failed_messages"] if not f.get("error")]

    if provider_error_msgs:
        print("\n=== Provider Errors ===")
        for fail in provider_error_msgs:
            print(f"- {fail['id']}: {fail['error']}")

    if answer_fail_msgs:
        print("\n=== Failed Messages ===")
        for fail in answer_fail_msgs:
            print(f"- {fail['id']}:")
            print(f"  Expected: {json.dumps(fail['expected'])}")
            print(f"  Actual:   {json.dumps(fail['actual'])}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
