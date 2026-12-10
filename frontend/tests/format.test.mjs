import test from "node:test";
import assert from "node:assert/strict";
import {
  formatDisplayDateTime,
  formatRelativeLabel,
  formatLongTodayKolkata,
  toKolkataDateInput,
  toKolkataTimeInput,
} from "../js/format.js";

test("formats timed deadline in Asia/Kolkata", () => {
  // 2026-12-11 05:30 UTC == 2026-12-11 11:00 IST
  const now = new Date("2026-12-10T04:30:00Z"); // Thu 10 Dec 10:00 IST
  const due = "2026-12-11T05:30:00Z";
  assert.equal(formatDisplayDateTime(due, false, now), "Fri 11 Dec, 11:00 am");
  assert.equal(formatRelativeLabel(due, false, now), "in 1 day");
});

test("formats all-day deadline as date only", () => {
  const now = new Date("2026-12-10T04:30:00Z"); // Thu 10 Dec 10:00 IST
  const due = "2026-12-11T18:29:00Z"; // Fri 11 Dec 23:59 IST
  assert.equal(formatDisplayDateTime(due, true, now), "Fri 11 Dec");
  assert.equal(formatRelativeLabel(due, true, now), "in 1 day");
  assert.equal(toKolkataDateInput(due), "2026-12-11");
  assert.equal(toKolkataTimeInput(due, true), "");
});

test("formats same-day 'in 7 hours' and 'Today, 5:00 pm'", () => {
  const now = new Date("2026-12-10T04:30:00Z"); // Thu 10 Dec 10:00 IST
  const due = "2026-12-10T11:30:00Z"; // Thu 10 Dec 17:00 IST
  assert.equal(formatDisplayDateTime(due, false, now), "Today, 5:00 pm");
  assert.equal(formatRelativeLabel(due, false, now), "in 7 hours");
});

test("formats '2 days overdue'", () => {
  const now = new Date("2026-12-10T04:30:00Z"); // Thu 10 Dec 10:00 IST
  const due = "2026-12-08T10:30:00Z"; // Tue 8 Dec 16:00 IST
  assert.equal(formatDisplayDateTime(due, false, now), "Tue 8 Dec, 4:00 pm");
  assert.equal(formatRelativeLabel(due, false, now), "2 days overdue");
});

test("handles Asia/Kolkata midnight boundary correctly", () => {
  // 2026-12-10 18:20 UTC == 2026-12-10 23:50 IST (still Thu 10 Dec in IST)
  const beforeMidnightIst = new Date("2026-12-10T18:20:00Z");
  // 2026-12-10 18:35 UTC == 2026-12-11 00:05 IST (now Fri 11 Dec in IST)
  const afterMidnightIst = new Date("2026-12-10T18:35:00Z");

  assert.equal(formatLongTodayKolkata(beforeMidnightIst), "Thursday 10 December 2026");
  assert.equal(formatLongTodayKolkata(afterMidnightIst), "Friday 11 December 2026");

  // Due 2026-12-11 18:29 UTC (Fri 11 Dec 23:59 IST)
  const dueFri = "2026-12-11T18:29:00Z";
  assert.equal(formatRelativeLabel(dueFri, true, beforeMidnightIst), "in 1 day");
  assert.equal(formatRelativeLabel(dueFri, true, afterMidnightIst), "due today");
  assert.equal(formatDisplayDateTime(dueFri, true, afterMidnightIst), "Today");
});
