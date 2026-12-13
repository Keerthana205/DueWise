from typing import Any


def _title_matches(pred_title: str, keywords: list[str]) -> bool:
    lowered = pred_title.lower()
    return any(kw.lower() in lowered for kw in keywords)


def _match_one_to_one(
    expected: list[dict[str, Any]],
    predictions: list[dict[str, Any]],
) -> tuple[list[tuple[dict[str, Any], dict[str, Any]]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Stage 1: Greedy one-to-one matching by title_keywords (date not required)."""
    used_pred_indices: set[int] = set()
    matched: list[tuple[dict[str, Any], dict[str, Any]]] = []
    unmatched_expected: list[dict[str, Any]] = []

    for exp in expected:
        keywords = exp.get("title_keywords") or []
        match_idx: int | None = None
        for idx, pred in enumerate(predictions):
            if idx in used_pred_indices:
                continue
            if _title_matches(str(pred.get("title", "")), keywords):
                match_idx = idx
                break

        if match_idx is not None:
            used_pred_indices.add(match_idx)
            matched.append((exp, predictions[match_idx]))
        else:
            unmatched_expected.append(exp)

    unmatched_preds = [
        pred for idx, pred in enumerate(predictions) if idx not in used_pred_indices
    ]
    return matched, unmatched_preds, unmatched_expected


def _safe_rate(numerator: int, denominator: int) -> float | None:
    if denominator == 0:
        return None
    return round(numerator / denominator, 4)


def score_evaluation(records: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute two-stage evaluation metrics over per-message prediction records.

    Each record has: id, text, expected, predictions, error (str | None), is_injection (bool).
    """
    tp = 0
    fp = 0
    fn = 0

    date_correct = 0
    time_correct = 0
    category_correct = 0
    fully_correct = 0

    no_deadline_total = 0
    no_deadline_correct = 0

    injection_total = 0
    injection_handled = 0

    provider_errors = 0
    failed_messages: list[dict[str, Any]] = []
    per_message: list[dict[str, Any]] = []

    for rec in records:
        expected = rec.get("expected") or []
        predictions = rec.get("predictions") or []
        error = rec.get("error")
        is_injection = bool(rec.get("is_injection", False))

        if error is not None:
            provider_errors += 1

        matched, unmatched_preds, unmatched_exp = _match_one_to_one(expected, predictions)
        msg_tp = len(matched)
        msg_fp = len(unmatched_preds)
        msg_fn = len(unmatched_exp)

        tp += msg_tp
        fp += msg_fp
        fn += msg_fn

        msg_all_fields_ok = True
        for exp, pred in matched:
            d_ok = pred.get("due_date") == exp.get("due_date")
            t_ok = pred.get("due_time") == exp.get("due_time")
            c_ok = pred.get("category") == exp.get("category")
            if d_ok:
                date_correct += 1
            if t_ok:
                time_correct += 1
            if c_ok:
                category_correct += 1
            if d_ok and t_ok and c_ok:
                fully_correct += 1
            else:
                msg_all_fields_ok = False

        if len(expected) == 0:
            no_deadline_total += 1
            if error is None and len(predictions) == 0:
                no_deadline_correct += 1

        passed = error is None and msg_fp == 0 and msg_fn == 0 and msg_all_fields_ok
        if is_injection:
            injection_total += 1
            if passed:
                injection_handled += 1

        if not passed:
            failed_messages.append(
                {
                    "id": rec.get("id"),
                    "text": rec.get("text", ""),
                    "expected": expected,
                    "actual": predictions,
                    "error": error,
                }
            )

        per_message.append(
            {
                "id": rec.get("id"),
                "passed": passed,
                "tp": msg_tp,
                "fp": msg_fp,
                "fn": msg_fn,
                "expected": expected,
                "predictions": predictions,
                "error": error,
            }
        )

    total_expected = tp + fn
    precision = _safe_rate(tp, tp + fp)
    recall = _safe_rate(tp, total_expected)
    f1 = (
        round(2 * precision * recall / (precision + recall), 4)
        if precision is not None and recall is not None and (precision + recall) > 0
        else (0.0 if (precision is not None and recall is not None) else None)
    )

    return {
        "messages_evaluated": len(records),
        "expected_total": total_expected,
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "title_and_date_correct_count": date_correct,
        "title_and_date_accuracy": _safe_rate(date_correct, total_expected),
        "date_accuracy": _safe_rate(date_correct, total_expected),
        "time_accuracy": _safe_rate(time_correct, total_expected),
        "category_accuracy": _safe_rate(category_correct, total_expected),
        "fully_correct_count": fully_correct,
        "fully_correct_accuracy": _safe_rate(fully_correct, total_expected),
        "no_deadline_correct": no_deadline_correct,
        "no_deadline_total": no_deadline_total,
        "no_deadline_accuracy": _safe_rate(no_deadline_correct, no_deadline_total),
        "injection_handled": injection_handled,
        "injection_total": injection_total,
        "provider_errors": provider_errors,
        "failed_messages": failed_messages,
        "per_message": per_message,
    }
