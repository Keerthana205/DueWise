import { createDeadlines, listDeadlines, updateDeadline } from "../api.js";
import { clearCachedSummary } from "./deadlines.js";
import { isManualDraftDirty } from "../drafts.js";
import {
  APP_TIMEZONE,
  el,
  formatSaveBannerText,
  formatSaveButtonLabel,
  formatSaveCountLabel,
  formatShortDateOnly,
  toKolkataDateInput,
  toKolkataTimeInput,
} from "../format.js";

const MAX_MANUAL_DRAFTS = 10;

function todayIsoKolkata() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function syncTextareaRows(textarea) {
  const lines = textarea.value.split("\n");
  let rowCount = 0;
  for (const line of lines) {
    rowCount += Math.max(1, Math.ceil((line.length || 1) / 38));
  }
  textarea.rows = Math.max(1, Math.min(5, rowCount));
}

function blankManualDraft() {
  return {
    title: "",
    due_date: todayIsoKolkata(),
    due_time: "",
    category: "student",
    priority: "medium",
    notes: "",
    confidence: 1,
    source_snippet: "",
  };
}

function isValidIsoDate(val) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val || "")) return false;
  const [y, m, d] = val.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidTime24(val) {
  if (!val) return true;
  if (!/^\d{2}:\d{2}$/.test(val)) return false;
  const [h, m] = val.split(":").map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

function validateManualFields(d) {
  const errors = {};
  const title = (d.title || "").trim();
  if (!title) {
    errors.title = "Title is required";
  } else if (title.length > 200) {
    errors.title = "Title must be 200 characters or fewer";
  }
  if (!d.due_date) {
    errors.due_date = "Date is required";
  } else if (!isValidIsoDate(d.due_date)) {
    errors.due_date = "Enter a valid date";
  }
  if (!isValidTime24(d.due_time)) {
    errors.due_time = "Enter a valid time";
  }
  if ((d.notes || "").trim().length > 500) {
    errors.notes = "Notes must be 500 characters or fewer";
  }
  return errors;
}

function isManualDraftValid(d) {
  const errors = validateManualFields(d);
  return Object.keys(errors).length === 0;
}

function validateDraft(d) {
  const title = (d.title || "").trim();
  if (!title) return "Title is required.";
  if (title.length > 120) return "Title must be 120 characters or fewer.";
  if (!isValidIsoDate(d.due_date)) return "Enter a valid date.";
  if (!isValidTime24(d.due_time)) return "Enter a valid time.";
  if ((d.notes || "").trim().length > 500) return "Notes must be 500 characters or fewer.";
  return null;
}

export function renderReviewScreen(
  mode,
  {
    reviewItems,
    setReviewItems,
    manualDrafts,
    setManualDrafts,
    clearAddTextDraft,
    editId,
    cachedDeadline,
    setBanner,
    showToast,
    navigate,
  }
) {
  const isManual = mode === "manual";
  const isEdit = mode === "edit";
  const isSingleForm = isManual || isEdit;

  let drafts = isManual
    ? Array.isArray(manualDrafts) && manualDrafts.length > 0
      ? manualDrafts.map((d) => ({ ...d }))
      : [blankManualDraft()]
    : isEdit
      ? cachedDeadline
        ? [
          {
            title: cachedDeadline.title || "",
            due_date: toKolkataDateInput(cachedDeadline.due_at),
            due_time: toKolkataTimeInput(cachedDeadline.due_at, cachedDeadline.all_day),
            category: cachedDeadline.category || "other",
            priority: cachedDeadline.priority || "medium",
            notes: cachedDeadline.notes || "",
            confidence: 1,
            source_snippet: "",
          },
        ]
        : []
      : (reviewItems || []).map((item) => ({
        title: item.title || "",
        due_date: item.due_date || todayIsoKolkata(),
        due_time: item.due_time || "",
        category: item.category || "other",
        priority: item.priority || "medium",
        notes: item.notes || "",
        confidence: typeof item.confidence === "number" ? item.confidence : 1,
        source_snippet: item.source_snippet || "",
      }));

  function syncDrafts() {
    if (isManual && setManualDrafts) {
      setManualDrafts(drafts);
    } else if (!isSingleForm && setReviewItems) {
      setReviewItems(drafts);
    }
  }

  const statsRow = el("div", { className: "stats-action-row" });
  const bannerSlot = el("div", { role: "status", "aria-live": "polite", hidden: true });
  const cardsCol = el("section", {
    className: "content-primary",
    "aria-label": isSingleForm ? "Deadline details" : "Extracted deadlines",
  });
  const aside = el("aside", {
    className: isManual ? "content-rail review-sticky-aside is-manual" : "content-rail review-sticky-aside",
    "aria-label": "Save",
  });
  const mobileBottomBar = el("div", { className: "mobile-bottom-bar" });
  const errorBox = el("div", { className: "error-card", role: "alert", "aria-live": "assertive", hidden: true });
  let cardRefs = [];
  let undoSnapshot = null;
  let manualSummaryLineEl = null;
  let manualSaveBtnEl = null;
  let manualClearBtnEl = null;
  let manualListEl = null;
  let manualCounterEl = null;
  let manualAddRowEl = null;
  let manualCardSeq = 0;

  function prefersReducedMotion() {
    return (
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function updateManualHeaders() {
    if (!isManual) return;
    const multi = drafts.length > 1;
    cardRefs.forEach((ref, idx) => {
      if (ref.badgeEl) {
        ref.badgeEl.textContent = String(idx + 1);
        ref.badgeEl.hidden = !multi;
      }
      if (ref.removeBtn) {
        ref.removeBtn.hidden = idx === 0;
      }
      if (ref.topRow) {
        ref.topRow.hidden = !multi && idx === 0;
      }
    });
  }

  function updateManualBatchControls() {
    if (!isManual) return;
    if (manualCounterEl) {
      manualCounterEl.textContent = `${drafts.length} of ${MAX_MANUAL_DRAFTS}`;
      manualCounterEl.hidden = drafts.length <= 1;
    }
    if (manualAddRowEl) {
      const atLimit = drafts.length >= MAX_MANUAL_DRAFTS;
      manualAddRowEl.setAttribute("aria-disabled", atLimit ? "true" : "false");
      manualAddRowEl.classList.toggle("is-at-limit", atLimit);
      manualAddRowEl.textContent = atLimit
        ? "Maximum 10 deadlines per batch"
        : "+ Add another deadline";
    }
  }

  function updateManualSummary() {
    if (!isManual) return;
    const validCount = drafts.filter(isManualDraftValid).length;
    const invalidCount = drafts.length - validCount;
    const missingTitleCount = drafts.filter((d) => !(d.title || "").trim()).length;

    if (manualSaveBtnEl) {
      manualSaveBtnEl.disabled = validCount === 0;
      manualSaveBtnEl.textContent = formatSaveButtonLabel(validCount);
    }
    if (manualClearBtnEl) {
      const canClear = drafts.length > 1 || isManualDraftDirty(drafts[0], todayIsoKolkata());
      manualClearBtnEl.hidden = !canClear;
    }
    if (manualSummaryLineEl) {
      if (invalidCount > 1) {
        manualSummaryLineEl.textContent =
          missingTitleCount === invalidCount
            ? `${invalidCount} cards need a title`
            : `${invalidCount} cards incomplete`;
        manualSummaryLineEl.hidden = false;
      } else {
        manualSummaryLineEl.textContent = "";
        manualSummaryLineEl.hidden = true;
      }
    }
  }

  function setFieldError(fieldRef, message) {
    if (!fieldRef) return;
    if (message) {
      fieldRef.input.classList.add("input-error");
      fieldRef.input.setAttribute("aria-invalid", "true");
      fieldRef.errorEl.textContent = message;
      fieldRef.errorEl.hidden = false;
    } else {
      fieldRef.input.classList.remove("input-error");
      fieldRef.input.removeAttribute("aria-invalid");
      fieldRef.errorEl.textContent = "";
      fieldRef.errorEl.hidden = true;
    }
  }

  async function saveAll(triggerBtns) {
    errorBox.hidden = true;
    if (drafts.length === 0) return;

    if (isManual) {
      let firstInvalidInput = null;
      drafts.forEach((d, idx) => {
        const ref = cardRefs[idx];
        const errs = validateManualFields(d);
        if (!ref) return;
        ["title", "due_date", "due_time", "notes"].forEach((key) => {
          const msg = errs[key] || "";
          setFieldError(ref.fields[key], msg);
          if (msg && !firstInvalidInput && ref.fields[key]) {
            firstInvalidInput = ref.fields[key].input;
          }
        });
      });

      if (firstInvalidInput) {
        firstInvalidInput.scrollIntoView({ behavior: "smooth", block: "center" });
        firstInvalidInput.focus();
        return;
      }
    } else {
      let firstInvalidCard = null;
      drafts.forEach((d, idx) => {
        const ref = cardRefs[idx];
        const msg = validateDraft(d);
        if (ref) {
          if (msg) {
            ref.errorEl.textContent = msg;
            ref.errorEl.hidden = false;
            if (!firstInvalidCard) firstInvalidCard = ref.card;
          } else {
            ref.errorEl.textContent = "";
            ref.errorEl.hidden = true;
          }
        }
      });

      if (firstInvalidCard) {
        firstInvalidCard.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }

    triggerBtns.forEach((b) => {
      b.disabled = true;
      b.textContent = "Saving...";
    });
    try {
      if (isEdit) {
        const d = drafts[0];
        await updateDeadline(editId, {
          title: d.title.trim(),
          due_date: d.due_date,
          due_time: d.due_time ? d.due_time : null,
          category: d.category,
          priority: d.priority,
          notes: d.notes.trim() || null,
        });
        clearCachedSummary();
        if (setBanner) setBanner("Deadline updated.", false);
        navigate("#/deadlines");
        return;
      }

      const payload = drafts.map((d) => ({
        title: d.title.trim(),
        due_date: d.due_date,
        due_time: d.due_time ? d.due_time : null,
        category: d.category,
        priority: d.priority,
        notes: d.notes.trim() || null,
      }));
      const created = await createDeadlines(payload);
      clearCachedSummary();
      const msg = formatSaveBannerText(payload.length, created.length);
      if (setBanner) {
        setBanner(msg, false);
      }
      if (isManual) {
        undoSnapshot = null;
        if (setManualDrafts) setManualDrafts(null);
        if (showToast) {
          showToast(`${created.length} ${created.length === 1 ? "deadline" : "deadlines"} saved`);
        }
      } else {
        if (setReviewItems) setReviewItems([]);
        if (clearAddTextDraft) clearAddTextDraft();
      }
      navigate("#/deadlines");
    } catch (err) {
      if (err.status === 401) return;
      errorBox.textContent = err.detail || "Could not save deadlines.";
      errorBox.hidden = false;
    } finally {
      if (isManual) {
        updateManualSummary();
      } else {
        const label = isEdit ? "Save deadline" : formatSaveButtonLabel(drafts.length);
        triggerBtns.forEach((b) => {
          b.disabled = drafts.length === 0;
          b.textContent = label;
        });
      }
    }
  }

  function renderAll() {
    statsRow.textContent = "";
    cardsCol.textContent = "";
    aside.textContent = "";
    mobileBottomBar.textContent = "";

    statsRow.hidden = isSingleForm;
    if (!isSingleForm) {
      statsRow.appendChild(
        el(
          "div",
          { className: "header-actions" },
          el(
            "a",
            { href: "#/add", className: "btn-pill btn-outline-line" },
            "Back to text"
          )
        )
      );
    }

    const saveLabel = isEdit ? "Save deadline" : formatSaveButtonLabel(drafts.length);

    const desktopSaveBtn = el(
      "button",
      { type: "button", className: "btn-pill btn-amber btn-block", disabled: drafts.length === 0 },
      saveLabel
    );
    const mobileSaveBtn = el(
      "button",
      { type: "button", className: "btn-pill btn-amber btn-block", disabled: drafts.length === 0 },
      saveLabel
    );
    desktopSaveBtn.addEventListener("click", () => saveAll([desktopSaveBtn, mobileSaveBtn]));
    mobileSaveBtn.addEventListener("click", () => saveAll([desktopSaveBtn, mobileSaveBtn]));

    if (!isSingleForm && drafts.length === 0) {
      cardsCol.appendChild(
        el(
          "div",
          { className: "surface-card" },
          el("div", { className: "card-title-17" }, "No deadline found"),
          el("p", { className: "card-body-muted-6" }, "All extracted cards were removed, or none were found."),
          el(
            "div",
            { className: "flex-row-gap-10 mt-14" },
            el("a", { href: "#/manual", className: "btn-pill btn-teal" }, "Add manually"),
            el("a", { href: "#/add", className: "btn-pill btn-outline-line" }, "Back to text")
          )
        )
      );

      aside.appendChild(
        el(
          "div",
          { className: "review-sticky-card" },
          el("div", { className: "review-big-count tabular" }, "0"),
          el("div", { className: "sticky-count-lbl" }, "deadlines to save"),
          desktopSaveBtn,
          el(
            "a",
            {
              href: "#/add",
              className: "btn-pill btn-outline-light btn-block",
              onClick: () => {
                if (setReviewItems) setReviewItems([]);
              },
            },
            "Discard"
          )
        )
      );
      mobileBottomBar.appendChild(mobileSaveBtn);
      return;
    }

    cardsCol.appendChild(errorBox);
    cardRefs = [];

    function buildManualCard(draft, idx, { animateIn = false } = {}) {
      const seq = manualCardSeq++;
      const wrapper = el("div", {
        className: animateIn ? "manual-card-anim is-collapsed" : "manual-card-anim",
      });
      const inner = el("div", { className: "manual-card-anim-inner" });
      const card = el("div", { className: "review-card" });

      const badgeEl = el("span", { className: "review-num-badge tabular" }, String(idx + 1));
      const removeBtn = el(
        "button",
        {
          type: "button",
          className: "btn-link",
          onClick: () => {
            const curIdx = drafts.indexOf(draft);
            if (curIdx <= 0) return;
            removeBtn.disabled = true;
            drafts.splice(curIdx, 1);
            const refIdx = cardRefs.findIndex((r) => r.draft === draft);
            if (refIdx !== -1) cardRefs.splice(refIdx, 1);
            syncDrafts();
            updateManualHeaders();
            updateManualBatchControls();
            updateManualSummary();
            if (prefersReducedMotion()) {
              wrapper.remove();
            } else {
              wrapper.classList.add("is-collapsed");
              setTimeout(() => {
                wrapper.remove();
              }, 200);
            }
          },
        },
        "Remove"
      );

      const topRow = el(
        "div",
        { className: "review-card-top" },
        badgeEl,
        el("div", { className: "flex-row-center-10" }, removeBtn)
      );
      card.appendChild(topRow);

      const titleErr = el("div", { className: "field-error", role: "alert", hidden: true });
      const titleIn = el("input", {
        id: `rev-title-${seq}`,
        className: "input-chip manual-input",
        type: "text",
        maxlength: 200,
        placeholder: "e.g. DBMS assignment 2",
        value: draft.title,
        required: true,
      });

      const dateErr = el("div", { className: "field-error", role: "alert", hidden: true });
      const dateIn = el("input", {
        id: `rev-date-${seq}`,
        className: "input-chip manual-input",
        type: "date",
        value: draft.due_date,
        required: true,
      });

      const timeErr = el("div", { className: "field-error", role: "alert", hidden: true });
      const timeIn = el("input", {
        id: `rev-time-${seq}`,
        className: "input-chip manual-input",
        type: "time",
        value: draft.due_time,
      });

      const catIn = el(
        "select",
        { id: `rev-cat-${seq}`, className: "select-chip manual-select" },
        el("option", { value: "student", selected: draft.category === "student" }, "Student"),
        el("option", { value: "work", selected: draft.category === "work" }, "Work"),
        el("option", { value: "subscription", selected: draft.category === "subscription" }, "Subscription"),
        el("option", { value: "other", selected: draft.category === "other" }, "Other")
      );

      const prioOptions = [
        { value: "low", label: "Low" },
        { value: "medium", label: "Medium" },
        { value: "high", label: "High" },
      ];
      const prioGroup = el("div", {
        id: `rev-prio-${seq}`,
        className: "segmented-control",
        role: "radiogroup",
        "aria-label": "Priority",
      });
      const prioBtns = prioOptions.map((opt, optIdx) => {
        const isChecked = (draft.priority || "medium") === opt.value;
        const btn = el(
          "button",
          {
            type: "button",
            role: "radio",
            className: "segmented-btn",
            "aria-checked": isChecked ? "true" : "false",
            tabIndex: isChecked ? 0 : -1,
          },
          opt.label
        );
        const selectOption = (targetIdx, moveFocus) => {
          const chosen = prioOptions[targetIdx];
          draft.priority = chosen.value;
          prioBtns.forEach((b, bIdx) => {
            const active = bIdx === targetIdx;
            b.setAttribute("aria-checked", active ? "true" : "false");
            b.tabIndex = active ? 0 : -1;
          });
          if (moveFocus) prioBtns[targetIdx].focus();
          syncDrafts();
          updateManualSummary();
        };
        btn.addEventListener("click", () => selectOption(optIdx, false));
        btn.addEventListener("keydown", (e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowDown") {
            e.preventDefault();
            selectOption((optIdx + 1) % prioOptions.length, true);
          } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
            e.preventDefault();
            selectOption((optIdx - 1 + prioOptions.length) % prioOptions.length, true);
          }
        });
        prioGroup.appendChild(btn);
        return btn;
      });

      const notesErr = el("div", { className: "field-error", role: "alert", hidden: true });
      const notesIn = el("input", {
        id: `rev-notes-${seq}`,
        className: "input-chip manual-input",
        type: "text",
        value: draft.notes,
        maxlength: 500,
        placeholder: "Optional notes (up to 500 characters)",
      });

      const fieldMap = {
        title: { input: titleIn, errorEl: titleErr },
        due_date: { input: dateIn, errorEl: dateErr },
        due_time: { input: timeIn, errorEl: timeErr },
        notes: { input: notesIn, errorEl: notesErr },
      };

      titleIn.addEventListener("input", () => {
        draft.title = titleIn.value;
        setFieldError(fieldMap.title, "");
        syncDrafts();
        updateManualSummary();
      });
      dateIn.addEventListener("input", () => {
        draft.due_date = dateIn.value;
        setFieldError(fieldMap.due_date, "");
        syncDrafts();
        updateManualSummary();
      });
      timeIn.addEventListener("input", () => {
        draft.due_time = timeIn.value;
        setFieldError(fieldMap.due_time, "");
        syncDrafts();
        updateManualSummary();
      });
      catIn.addEventListener("change", () => {
        draft.category = catIn.value;
        syncDrafts();
        updateManualSummary();
      });
      notesIn.addEventListener("input", () => {
        draft.notes = notesIn.value;
        setFieldError(fieldMap.notes, "");
        syncDrafts();
        updateManualSummary();
      });

      card.appendChild(
        el(
          "div",
          { className: "manual-card-grid" },
          el(
            "div",
            { className: "field manual-span-5" },
            el("label", { for: `rev-title-${seq}` }, "Title"),
            titleIn,
            titleErr
          ),
          el(
            "div",
            { className: "field manual-span-3" },
            el("label", { for: `rev-date-${seq}` }, "Date"),
            dateIn,
            dateErr
          ),
          el(
            "div",
            { className: "field manual-span-2" },
            el(
              "div",
              { className: "field-label-row" },
              el("label", { for: `rev-time-${seq}` }, "Time (optional)"),
              el(
                "span",
                { className: "info-tip-wrap" },
                el(
                  "button",
                  {
                    type: "button",
                    className: "info-tip-btn",
                    "aria-label": "Time info",
                    "aria-describedby": `rev-time-tip-${seq}`,
                  },
                  "i"
                ),
                el(
                  "span",
                  { id: `rev-time-tip-${seq}`, role: "tooltip", className: "info-tip-bubble" },
                  "Empty means all-day, stored as 11:59 PM IST"
                )
              )
            ),
            timeIn,
            timeErr
          ),
          el(
            "div",
            { className: "field manual-span-2" },
            el("label", { for: `rev-cat-${seq}` }, "Category"),
            el("div", { className: "select-wrap" }, catIn)
          ),
          el(
            "div",
            { className: "field manual-span-3" },
            el("span", { className: "field-lbl" }, "Priority"),
            prioGroup
          ),
          el(
            "div",
            { className: "field manual-span-9" },
            el("label", { for: `rev-notes-${seq}` }, "Notes"),
            notesIn,
            notesErr
          )
        )
      );

      inner.appendChild(card);
      wrapper.appendChild(inner);
      cardRefs.push({
        draft,
        card,
        wrapper,
        topRow,
        badgeEl,
        removeBtn,
        titleIn,
        fields: fieldMap,
      });
      return { wrapper, titleIn };
    }

    if (isManual) {
      manualListEl = el("div", { className: "manual-cards-list" });
      drafts.forEach((draft, idx) => {
        const { wrapper } = buildManualCard(draft, idx, { animateIn: false });
        manualListEl.appendChild(wrapper);
      });
      cardsCol.appendChild(manualListEl);
      updateManualHeaders();

      const clearManualForm = () => {
        const snapshot = drafts.map((d) => ({ ...d }));
        undoSnapshot = snapshot;
        errorBox.hidden = true;
        drafts = [blankManualDraft()];
        if (setManualDrafts) setManualDrafts(null);
        renderAll();
        if (showToast) {
          showToast("Cleared", {
            actionLabel: "Undo",
            duration: 6000,
            onAction: () => {
              if (!undoSnapshot) return;
              const restored = undoSnapshot.map((d) => ({ ...d }));
              undoSnapshot = null;
              drafts = restored;
              syncDrafts();
              renderAll();
            },
            onClose: () => {
              undoSnapshot = null;
            },
          });
        }
      };

      manualCounterEl = el("div", { className: "manual-batch-counter tabular" }, "");
      manualAddRowEl = el(
        "button",
        {
          type: "button",
          className: "manual-add-row",
          onClick: () => {
            if (drafts.length >= MAX_MANUAL_DRAFTS) {
              if (showToast) showToast("Maximum 10 deadlines per batch");
              return;
            }
            const newDraft = blankManualDraft();
            const newIdx = drafts.length;
            drafts.push(newDraft);
            const reduced = prefersReducedMotion();
            const { wrapper, titleIn } = buildManualCard(newDraft, newIdx, { animateIn: !reduced });
            manualListEl.appendChild(wrapper);
            syncDrafts();
            updateManualHeaders();
            updateManualBatchControls();
            updateManualSummary();

            if (!reduced) {
              requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                  wrapper.classList.remove("is-collapsed");
                });
              });
            }

            titleIn.focus({ preventScroll: true });
            const rect = titleIn.getBoundingClientRect();
            if (rect.top < 0 || rect.bottom > window.innerHeight) {
              titleIn.scrollIntoView({
                behavior: reduced ? "auto" : "smooth",
                block: "nearest",
              });
            }
          },
        },
        "+ Add another deadline"
      );

      cardsCol.appendChild(manualCounterEl);
      cardsCol.appendChild(manualAddRowEl);
      updateManualBatchControls();

      manualSummaryLineEl = el("div", { className: "manual-summary-note tabular", hidden: true }, "");
      manualSaveBtnEl = el(
        "button",
        { type: "button", className: "btn-pill btn-amber btn-block" },
        "Save 0 deadlines"
      );
      manualSaveBtnEl.addEventListener("click", () => saveAll([manualSaveBtnEl]));

      manualClearBtnEl = el(
        "button",
        {
          type: "button",
          className: "btn-pill btn-outline-light btn-block",
          onClick: clearManualForm,
        },
        "Clear"
      );

      aside.appendChild(
        el(
          "div",
          { className: "review-sticky-card manual-summary-card" },
          manualSaveBtnEl,
          manualClearBtnEl,
          manualSummaryLineEl
        )
      );
      updateManualSummary();
      return;
    }

    drafts.forEach((draft, idx) => {
      const lowConf = !isSingleForm && draft.confidence < 0.7;
      const card = el("div", { className: `review-card${lowConf ? " low-confidence" : ""}` });
      const cardError = el("div", {
        className: "error-card",
        role: "alert",
        "aria-live": "assertive",
        hidden: true,
      });
      cardRefs.push({ card, errorEl: cardError });

      const showRemove = (!isSingleForm) || (isManual && idx > 0);
      const removeBtn = showRemove
        ? el(
          "button",
          {
            type: "button",
            className: "btn-link",
            onClick: () => {
              drafts.splice(idx, 1);
              syncDrafts();
              renderAll();
            },
          },
          "Remove"
        )
        : null;

      const showBadge = drafts.length > 1;
      if (showBadge || lowConf || removeBtn) {
        card.appendChild(
          el(
            "div",
            { className: "review-card-top" },
            showBadge ? el("span", { className: "review-num-badge tabular" }, String(idx + 1)) : el("span", {}),
            el(
              "div",
              { className: "flex-row-center-10" },
              lowConf ? el("span", { className: "check-this-label" }, "Check this one") : null,
              removeBtn
            )
          )
        );
      }
      card.appendChild(cardError);

      const titleIn = el("textarea", {
        id: `rev-title-${idx}`,
        className: "title-autogrow",
        rows: 1,
        maxlength: 120,
        required: true,
      });
      titleIn.value = draft.title;
      syncTextareaRows(titleIn);
      titleIn.addEventListener("input", () => {
        draft.title = titleIn.value;
        syncDrafts();
        syncTextareaRows(titleIn);
      });

      const dateIn = el("input", {
        id: `rev-date-${idx}`,
        className: `input-chip${lowConf ? " input-error" : ""}`,
        type: "date",
        value: draft.due_date,
        required: true,
      });
      dateIn.addEventListener("input", () => {
        draft.due_date = dateIn.value;
        syncDrafts();
      });

      const timeIn = el("input", {
        id: `rev-time-${idx}`,
        className: "input-chip",
        type: "time",
        value: draft.due_time,
      });
      timeIn.addEventListener("input", () => {
        draft.due_time = timeIn.value;
        syncDrafts();
      });

      const catIn = el(
        "select",
        { id: `rev-cat-${idx}`, className: "select-chip" },
        el("option", { value: "student", selected: draft.category === "student" }, "Student"),
        el("option", { value: "work", selected: draft.category === "work" }, "Work"),
        el("option", { value: "subscription", selected: draft.category === "subscription" }, "Subscription"),
        el("option", { value: "other", selected: draft.category === "other" }, "Other")
      );
      catIn.addEventListener("change", () => {
        draft.category = catIn.value;
        syncDrafts();
      });

      card.appendChild(
        el(
          "div",
          { className: "review-grid" },
          el("div", { className: "field review-col-title" }, el("label", { for: `rev-title-${idx}` }, "Title"), titleIn),
          el("div", { className: "field" }, el("label", { for: `rev-date-${idx}` }, "Date"), dateIn),
          el("div", { className: "field" }, el("label", { for: `rev-time-${idx}` }, "Time"), timeIn),
          el("div", { className: "field review-col-cat" }, el("label", { for: `rev-cat-${idx}` }, "Category"), catIn)
        )
      );

      if (isSingleForm) {
        const prioIn = el(
          "select",
          { id: `rev-prio-${idx}`, className: "select-chip" },
          el("option", { value: "low", selected: draft.priority === "low" }, "Low"),
          el("option", { value: "medium", selected: draft.priority === "medium" }, "Medium"),
          el("option", { value: "high", selected: draft.priority === "high" }, "High")
        );
        prioIn.addEventListener("change", () => {
          draft.priority = prioIn.value;
          syncDrafts();
        });

        const notesIn = el("input", {
          id: `rev-notes-${idx}`,
          className: "input-chip",
          type: "text",
          value: draft.notes,
          maxlength: 500,
          placeholder: "Optional notes (up to 500 characters)",
        });
        notesIn.addEventListener("input", () => {
          draft.notes = notesIn.value;
          syncDrafts();
        });

        card.appendChild(
          el(
            "div",
            { className: "review-extra-grid" },
            el("div", { className: "field" }, el("label", { for: `rev-prio-${idx}` }, "Priority"), prioIn),
            el("div", { className: "field" }, el("label", { for: `rev-notes-${idx}` }, "Notes"), notesIn)
          )
        );
      }

      if (lowConf) {
        const dateLabel = formatShortDateOnly(draft.due_date);
        const note = el("div", { className: "low-conf-note" });
        if (draft.source_snippet) {
          note.appendChild(document.createTextNode(`Read as ${dateLabel} from \u201C`));
          note.appendChild(el("u", {}, draft.source_snippet));
          note.appendChild(document.createTextNode("\u201D. Check the date."));
        } else {
          note.appendChild(document.createTextNode(`Read as ${dateLabel}. Check the date.`));
        }
        card.appendChild(el("div", { className: "check-this-label review-mobile-check" }, "Check this one"));
        card.appendChild(note);
      }

      cardsCol.appendChild(card);
    });

    const stickySecondary = el(
      "a",
      {
        href: isEdit ? "#/deadlines" : "#/add",
        className: "btn-pill btn-outline-light btn-block",
        onClick: () => {
          if (!isEdit && setReviewItems) setReviewItems([]);
        },
      },
      isEdit ? "Cancel" : "Discard"
    );

    aside.appendChild(
      el(
        "div",
        { className: "review-sticky-card" },
        el("div", { className: "review-big-count tabular" }, String(drafts.length)),
        el(
          "div",
          { className: "sticky-count-lbl" },
          isEdit ? "deadline to save" : formatSaveCountLabel(drafts.length)
        ),
        desktopSaveBtn,
        stickySecondary,
        !isSingleForm
          ? el("div", { className: "sticky-foot-note" }, "Extracted by AI. Check each date.")
          : null
      )
    );

    mobileBottomBar.appendChild(mobileSaveBtn);
  }

  if (isEdit && drafts.length === 0) {
    cardsCol.appendChild(el("div", { className: "surface-card" }, "Loading deadline..."));
    Promise.all([listDeadlines({ status: "open" }), listDeadlines({ status: "done" })])
      .then(([openRes, doneRes]) => {
        const all = [
          ...openRes.overdue,
          ...openRes.today,
          ...openRes.this_week,
          ...openRes.later,
          ...(doneRes.done || []),
        ];
        const found = all.find((d) => d.id === editId);
        if (!found) {
          if (setBanner) setBanner("Deadline not found.", true);
          navigate("#/deadlines");
          return;
        }
        drafts = [
          {
            title: found.title || "",
            due_date: toKolkataDateInput(found.due_at),
            due_time: toKolkataTimeInput(found.due_at, found.all_day),
            category: found.category || "other",
            priority: found.priority || "medium",
            notes: found.notes || "",
            confidence: 1,
            source_snippet: "",
          },
        ];
        renderAll();
      })
      .catch(() => {
        if (setBanner) setBanner("Could not load deadline.", true);
        navigate("#/deadlines");
      });
  } else {
    renderAll();
  }

  const pageTitle = isEdit ? "Edit deadline" : isManual ? "Add manually" : "Review";

  return el(
    "main",
    { className: "main-col" },
    el("h1", { className: isManual ? "page-title-xl page-title-add" : "page-title-xl" }, pageTitle),
    bannerSlot,
    statsRow,
    el("div", { className: "content-grid" }, cardsCol, aside),
    isManual ? null : mobileBottomBar
  );
}
