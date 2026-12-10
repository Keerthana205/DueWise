from datetime import datetime, timedelta, timezone

from app.config import APP_TZ
from app.models import Deadline


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _strip_control_chars(value: str, preserve_newlines: bool = False) -> str:
    cleaned_chars: list[str] = []
    for ch in value:
        code = ord(ch)
        if code == 10 and preserve_newlines:
            cleaned_chars.append(ch)
        elif code < 32 or code == 127:
            continue
        else:
            cleaned_chars.append(ch)
    return "".join(cleaned_chars)


def _escape_ics_text(value: str) -> str:
    return (
        value.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\n", "\\n")
    )


def _fold_ics_line(line: str, max_octets: int = 75) -> list[str]:
    encoded = line.encode("utf-8")
    if len(encoded) <= max_octets:
        return [line]

    folded: list[str] = []
    current_chars: list[str] = []
    current_bytes = 0
    limit = max_octets

    for ch in line:
        ch_bytes = len(ch.encode("utf-8"))
        if current_bytes + ch_bytes > limit:
            folded.append("".join(current_chars))
            current_chars = [" ", ch]
            current_bytes = 1 + ch_bytes
            limit = max_octets
        else:
            current_chars.append(ch)
            current_bytes += ch_bytes

    if current_chars:
        folded.append("".join(current_chars))
    return folded


def build_ics_calendar(deadlines: list[Deadline], now_utc: datetime | None = None) -> bytes:
    stamp = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    raw_lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//DueWise//Deadlines//EN",
        "CALSCALE:GREGORIAN",
    ]

    for item in deadlines:
        due_utc = _ensure_utc(item.due_at)
        clean_title = _strip_control_chars(item.title, preserve_newlines=False).strip()
        escaped_title = _escape_ics_text(clean_title)

        raw_lines.append("BEGIN:VEVENT")
        raw_lines.append(f"UID:deadline-{item.id}@duewise.app")
        raw_lines.append(f"DTSTAMP:{stamp}")

        if item.all_day:
            local_date = due_utc.astimezone(APP_TZ).date()
            next_date = local_date + timedelta(days=1)
            raw_lines.append(f"DTSTART;VALUE=DATE:{local_date.strftime('%Y%m%d')}")
            raw_lines.append(f"DTEND;VALUE=DATE:{next_date.strftime('%Y%m%d')}")
        else:
            end_utc = due_utc + timedelta(minutes=30)
            raw_lines.append(f"DTSTART:{due_utc.strftime('%Y%m%dT%H%M%SZ')}")
            raw_lines.append(f"DTEND:{end_utc.strftime('%Y%m%dT%H%M%SZ')}")

        raw_lines.append(f"SUMMARY:{escaped_title}")
        raw_lines.append(f"CATEGORIES:{item.category.upper()}")

        if item.notes:
            normalized_notes = item.notes.replace("\r\n", "\n").replace("\r", "\n")
            clean_notes = _strip_control_chars(normalized_notes, preserve_newlines=True).strip()
            if clean_notes:
                raw_lines.append(f"DESCRIPTION:{_escape_ics_text(clean_notes)}")

        raw_lines.append("END:VEVENT")

    raw_lines.append("END:VCALENDAR")

    folded_lines: list[str] = []
    for line in raw_lines:
        folded_lines.extend(_fold_ics_line(line))

    return ("\r\n".join(folded_lines) + "\r\n").encode("utf-8")
