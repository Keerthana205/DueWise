import test from "node:test";
import assert from "node:assert/strict";
import {
  formatCountdown,
  formatDateChip,
  formatDisplayDateTime,
  formatMobileRelativeLabel,
  formatNextDueStatus,
  formatRelativeLabel,
  formatRowDueTime,
  formatSaveBannerText,
  formatSaveButtonLabel,
  formatSaveCountLabel,
  formatShortDateOnly,
  getInitials,
  isDueWiseDailyLimitError,
  formatLongTodayKolkata,
  toKolkataDateInput,
  toKolkataTimeInput,
} from "../js/format.js";
import {
  clearAllDrafts,
  createEmptyDrafts,
  hasUnsavedContent,
  isManualDraftDirty,
} from "../js/drafts.js";
import { clearCachedSummary, getSummaryEpoch } from "../js/screens/deadlines.js";

test("formats timed deadline in Asia/Kolkata", () => {
  const now = new Date("2026-12-10T04:30:00Z"); // Thu 10 Dec 10:00 IST
  const due = "2026-12-11T05:30:00Z"; // Fri 11 Dec 11:00 IST
  assert.equal(formatDisplayDateTime(due, false, now), "Fri 11 Dec, 11:00 am");
  assert.equal(formatRelativeLabel(due, false, now), "in 1 day");
});

test("formats all-day deadline as date only", () => {
  const now = new Date("2026-12-10T04:30:00Z");
  const due = "2026-12-11T18:29:00Z"; // Fri 11 Dec 23:59 IST
  assert.equal(formatDisplayDateTime(due, true, now), "Fri 11 Dec");
  assert.equal(formatRelativeLabel(due, true, now), "in 1 day");
  assert.equal(toKolkataDateInput(due), "2026-12-11");
  assert.equal(toKolkataTimeInput(due, true), "");
});

test("handles Asia/Kolkata midnight boundary correctly", () => {
  const beforeMidnightIst = new Date("2026-12-10T18:20:00Z"); // 23:50 IST Thu 10 Dec
  const afterMidnightIst = new Date("2026-12-10T18:35:00Z"); // 00:05 IST Fri 11 Dec

  assert.equal(formatLongTodayKolkata(beforeMidnightIst), "Thursday 10 December 2026");
  assert.equal(formatLongTodayKolkata(afterMidnightIst), "Friday 11 December 2026");

  const dueFri = "2026-12-11T18:29:00Z";
  assert.equal(formatRelativeLabel(dueFri, true, beforeMidnightIst), "in 1 day");
  assert.equal(formatRelativeLabel(dueFri, true, afterMidnightIst), "today");
  assert.equal(formatDisplayDateTime(dueFri, true, afterMidnightIst), "Today");
});

test("formats countdown for HH:MM:SS, days+hours, and all-day items", () => {
  const now = new Date("2026-12-10T09:49:48Z"); // 15:19:48 IST
  const dueTimed = "2026-12-10T11:30:00Z"; // 17:00:00 IST (1h 40m 12s away)
  assert.equal(formatCountdown(dueTimed, now), "01:40:12");
  assert.deepEqual(formatDateChip(dueTimed), { day: "10", month: "DEC" });

  const far = "2026-12-20T11:30:00Z"; // > 99h away
  assert.equal(formatCountdown(far, now), "10d 1h");

  assert.equal(
    formatNextDueStatus({ due_at: "2026-12-10T18:29:00Z", all_day: true }, now),
    "Due today"
  );
  assert.equal(
    formatNextDueStatus({ due_at: "2026-12-11T18:29:00Z", all_day: true }, now),
    "Tomorrow"
  );
  assert.equal(
    formatNextDueStatus({ due_at: "2026-12-13T18:29:00Z", all_day: true }, now),
    "in 3 days"
  );
});

test("implements every D3 relative-time rule for desktop and mobile", () => {
  const now = new Date("2026-12-10T04:30:00Z"); // Thu 10 Dec 10:00 IST

  // Passed today < 60 min
  assert.equal(formatRelativeLabel("2026-12-10T04:05:00Z", false, now), "25 min overdue");
  assert.equal(formatMobileRelativeLabel("2026-12-10T04:05:00Z", false, now), "25 min late");

  // Passed today >= 60 min
  assert.equal(formatRelativeLabel("2026-12-10T02:30:00Z", false, now), "2 h overdue");
  assert.equal(formatMobileRelativeLabel("2026-12-10T02:30:00Z", false, now), "2 h late");

  // Earlier calendar date (47 hours after 4pm Tue 8 Dec is 3pm Thu 10 Dec -> 2 calendar days)
  const now47h = new Date("2026-12-10T09:30:00Z"); // Thu 10 Dec 15:00 IST
  const tue4pm = "2026-12-08T10:30:00Z"; // Tue 8 Dec 16:00 IST
  assert.equal(formatRelativeLabel(tue4pm, false, now47h), "2 days overdue");
  assert.equal(formatMobileRelativeLabel(tue4pm, false, now47h), "2 days late");
  assert.equal(formatRelativeLabel("2026-12-09T10:30:00Z", false, now), "1 day overdue");
  assert.equal(formatMobileRelativeLabel("2026-12-09T10:30:00Z", false, now), "1 day late");

  // Later today < 60 min
  assert.equal(formatRelativeLabel("2026-12-10T05:00:00Z", false, now), "in 30 min");
  assert.equal(formatMobileRelativeLabel("2026-12-10T05:00:00Z", false, now), "in 30 m");

  // Later today >= 60 min
  assert.equal(formatRelativeLabel("2026-12-10T06:10:00Z", false, now), "in 1 h 40 min");
  assert.equal(formatMobileRelativeLabel("2026-12-10T06:10:00Z", false, now), "in 1 h 40 m");

  // Today all-day
  assert.equal(formatRelativeLabel("2026-12-10T18:29:00Z", true, now), "today");
  assert.equal(formatMobileRelativeLabel("2026-12-10T18:29:00Z", true, now), "today");

  // Tomorrow & Later
  assert.equal(formatRelativeLabel("2026-12-11T05:30:00Z", false, now), "in 1 day");
  assert.equal(formatMobileRelativeLabel("2026-12-11T05:30:00Z", false, now), "tomorrow");
  assert.equal(formatRelativeLabel("2026-12-13T05:30:00Z", false, now), "in 3 days");
  assert.equal(formatMobileRelativeLabel("2026-12-13T05:30:00Z", false, now), "in 3 days");
});

test("includes year on dates when year differs from current year", () => {
  const now = new Date("2026-12-10T04:30:00Z"); // 2026 IST
  assert.equal(formatRowDueTime("2026-12-10T18:29:00Z", true, now), "Thu");
  assert.equal(formatRowDueTime("2026-12-28T18:29:00Z", true, now), "Mon");
  assert.equal(formatRowDueTime("2027-01-03T18:29:00Z", true, now), "Sun 3 Jan 2027");
  assert.equal(formatRowDueTime("2027-01-03T10:30:00Z", false, now), "Sun 3 Jan 2027, 4:00 pm");
  assert.equal(formatShortDateOnly("2026-12-16", now), "Wed 16 Dec");
  assert.equal(formatShortDateOnly("2027-01-03", now), "Sun 3 Jan 2027");
});

test("formats saved vs skipped banner text", () => {
  assert.equal(formatSaveBannerText(3, 3), "Saved 3 deadlines.");
  assert.equal(formatSaveBannerText(1, 1), "Saved 1 deadline.");
  assert.equal(
    formatSaveBannerText(3, 2),
    "Saved 2 deadlines. 1 already existed and was skipped."
  );
  assert.equal(
    formatSaveBannerText(4, 2),
    "Saved 2 deadlines. 2 already existed and were skipped."
  );
  assert.equal(
    formatSaveBannerText(3, 0),
    "Nothing new to save. All 3 already existed."
  );
});

test("getInitials returns single uppercase first letter of email username", () => {
  assert.equal(getInitials("keerthanadevan2005@gmail.com"), "K");
  assert.equal(getInitials("alice.smith@example.com"), "A");
  assert.equal(getInitials("  bob@example.com"), "B");
  assert.equal(getInitials(""), "D");
});

test("formats singular and plural save count and button labels", () => {
  assert.equal(formatSaveCountLabel(0), "deadlines to save");
  assert.equal(formatSaveCountLabel(1), "deadline to save");
  assert.equal(formatSaveCountLabel(3), "deadlines to save");
  assert.equal(formatSaveCountLabel(10), "deadlines to save");

  assert.equal(formatSaveButtonLabel(0), "Save 0 deadlines");
  assert.equal(formatSaveButtonLabel(1), "Save 1 deadline");
  assert.equal(formatSaveButtonLabel(3), "Save 3 deadlines");
  assert.equal(formatSaveButtonLabel(10), "Save 10 deadlines");
});

test("draft helpers track empty, dirty, and cleared states", () => {
  const today = "2026-12-13";
  const drafts = createEmptyDrafts();
  assert.deepEqual(drafts, { addText: "", manual: null, reviewEdits: null });
  assert.equal(hasUnsavedContent(drafts, [], today), false);

  drafts.addText = "Lab report due Friday";
  assert.equal(hasUnsavedContent(drafts, [], today), true);

  clearAllDrafts(drafts);
  assert.deepEqual(drafts, { addText: "", manual: null, reviewEdits: null });
  assert.equal(hasUnsavedContent(drafts, [], today), false);

  const defaultCard = {
    title: "",
    due_date: today,
    due_time: "",
    category: "student",
    priority: "medium",
    notes: "",
  };
  assert.equal(isManualDraftDirty(defaultCard, today), false);
  drafts.manual = [{ ...defaultCard }];
  assert.equal(hasUnsavedContent(drafts, [], today), false);

  drafts.manual = [{ ...defaultCard }, { ...defaultCard }];
  assert.equal(hasUnsavedContent(drafts, [], today), true);

  drafts.manual = [{ ...defaultCard, title: "Quiz" }];
  assert.equal(isManualDraftDirty(drafts.manual[0], today), true);
  assert.equal(hasUnsavedContent(drafts, [], today), true);

  clearAllDrafts(drafts);
  assert.equal(hasUnsavedContent(drafts, [{ title: "Extracted" }], today), true);
  assert.equal(hasUnsavedContent(drafts, [], today), false);
});

test("isDueWiseDailyLimitError distinguishes DueWise limits from provider 429", () => {
  assert.equal(
    isDueWiseDailyLimitError({ status: 429, detail: "Daily extraction limit reached. Please try again tomorrow." }),
    true
  );
  assert.equal(
    isDueWiseDailyLimitError({ status: 429, detail: "DueWise has reached its daily AI capacity. Manual entry still works." }),
    true
  );
  assert.equal(
    isDueWiseDailyLimitError({ status: 429, detail: "The AI service is busy. Try again in a minute, or add the deadline manually." }),
    false
  );
  assert.equal(isDueWiseDailyLimitError({ status: 503, detail: "Daily extraction limit" }), false);
});

test("clearCachedSummary increments summaryEpoch to invalidate in-flight summary fetches", () => {
  const e0 = getSummaryEpoch();
  clearCachedSummary();
  const e1 = getSummaryEpoch();
  clearCachedSummary();
  const e2 = getSummaryEpoch();
  assert.equal(e1, e0 + 1);
  assert.equal(e2, e1 + 1);
});
