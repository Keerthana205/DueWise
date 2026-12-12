import { createDeadlines, listDeadlines, updateDeadline } from "../api.js";
import {
  APP_TIMEZONE,
  el,
  formatSaveBannerText,
  formatShortDateOnly,
  toKolkataDateInput,
  toKolkataTimeInput,
} from "../format.js";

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

export function renderReviewScreen(
  mode,
  { reviewItems, setReviewItems, editId, cachedDeadline, setBanner, navigate }
) {
  const isManual = mode === "manual";
  const isEdit = mode === "edit";
  const isSingleForm = isManual || isEdit;

  let drafts = isManual
    ? [
        {
          title: "",
          due_date: todayIsoKolkata(),
          due_time: "",
          category: "student",
          priority: "medium",
          notes: "",
          confidence: 1,
          source_snippet: "",
        },
      ]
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
          notes: "",
          confidence: typeof item.confidence === "number" ? item.confidence : 1,
          source_snippet: item.source_snippet || "",
        }));

  const statsRow = el("div", { className: "stats-action-row" });
  const bannerSlot = el("div", { role: "status", "aria-live": "polite", hidden: true });
  const cardsCol = el("section", {
    className: "content-primary",
    "aria-label": isSingleForm ? "Deadline details" : "Extracted deadlines",
  });
  const aside = el("aside", { className: "content-rail review-sticky-aside", "aria-label": "Save" });
  const mobileBottomBar = el("div", { className: "mobile-bottom-bar" });
  const errorBox = el("div", { className: "error-card", role: "alert", "aria-live": "assertive", hidden: true });

  function showManualBanner(text) {
    bannerSlot.textContent = "";
    bannerSlot.className = "status-banner";
    bannerSlot.appendChild(el("span", {}, text));
    bannerSlot.appendChild(
      el(
        "button",
        {
          type: "button",
          className: "banner-dismiss",
          onClick: () => {
            bannerSlot.hidden = true;
          },
        },
        "Dismiss"
      )
    );
    bannerSlot.hidden = false;
  }

  async function saveAll(triggerBtns) {
    errorBox.hidden = true;
    if (drafts.length === 0) return;

    for (const d of drafts) {
      if (!d.title.trim()) {
        errorBox.textContent = "Every deadline needs a title.";
        errorBox.hidden = false;
        return;
      }
      if (!d.due_date) {
        errorBox.textContent = "Every deadline needs a date.";
        errorBox.hidden = false;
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
      const msg = formatSaveBannerText(payload.length, created.length);
      if (isManual) {
        drafts = [
          {
            title: "",
            due_date: todayIsoKolkata(),
            due_time: "",
            category: "student",
            priority: "medium",
            notes: "",
            confidence: 1,
            source_snippet: "",
          },
        ];
        renderAll();
        showManualBanner(msg);
        return;
      }
      if (setBanner) {
        setBanner(msg, false);
      }
      if (setReviewItems) setReviewItems([]);
      navigate("#/deadlines");
    } catch (err) {
      if (err.status === 401) return;
      errorBox.textContent = err.detail || "Could not save deadlines.";
      errorBox.hidden = false;
    } finally {
      const label = isSingleForm
        ? "Save deadline"
        : `Save ${drafts.length} ${drafts.length === 1 ? "deadline" : "deadlines"}`;
      triggerBtns.forEach((b) => {
        b.disabled = drafts.length === 0;
        b.textContent = label;
      });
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

    const saveLabel = isSingleForm
      ? "Save deadline"
      : `Save ${drafts.length} ${drafts.length === 1 ? "deadline" : "deadlines"}`;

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
          el("a", { href: "#/add", className: "btn-pill btn-outline-light btn-block" }, "Discard")
        )
      );
      mobileBottomBar.appendChild(mobileSaveBtn);
      return;
    }

    cardsCol.appendChild(errorBox);

    drafts.forEach((draft, idx) => {
      const lowConf = !isSingleForm && draft.confidence < 0.7;
      const card = el("div", { className: `review-card${lowConf ? " low-confidence" : ""}` });

      const removeBtn = !isSingleForm
        ? el(
            "button",
            {
              type: "button",
              className: "btn-link",
              onClick: () => {
                drafts.splice(idx, 1);
                renderAll();
              },
            },
            "Remove"
          )
        : null;

      card.appendChild(
        el(
          "div",
          { className: "review-card-top" },
          el("span", { className: "review-num-badge tabular" }, String(idx + 1)),
          el(
            "div",
            { className: "flex-row-center-10" },
            lowConf ? el("span", { className: "check-this-label" }, "Check this one") : null,
            removeBtn
          )
        )
      );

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
      });

      const timeIn = el("input", {
        id: `rev-time-${idx}`,
        className: "input-chip",
        type: "time",
        value: draft.due_time,
      });
      timeIn.addEventListener("input", () => {
        draft.due_time = timeIn.value;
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

    const clearManualForm = () => {
      errorBox.hidden = true;
      drafts = [
        {
          title: "",
          due_date: todayIsoKolkata(),
          due_time: "",
          category: "student",
          priority: "medium",
          notes: "",
          confidence: 1,
          source_snippet: "",
        },
      ];
      renderAll();
    };

    if (isManual) {
      cardsCol.appendChild(
        el(
          "div",
          { className: "mobile-controls-row" },
          el(
            "button",
            { type: "button", className: "btn-pill btn-outline-line", onClick: clearManualForm },
            "Clear"
          )
        )
      );
    }

    const stickySecondary = isManual
      ? el(
          "button",
          { type: "button", className: "btn-pill btn-outline-light btn-block", onClick: clearManualForm },
          "Clear"
        )
      : el(
          "a",
          { href: isEdit ? "#/deadlines" : "#/add", className: "btn-pill btn-outline-light btn-block" },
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
          isSingleForm ? "deadline to save" : `${drafts.length === 1 ? "deadline" : "deadlines"} to save`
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
    el("h1", { className: "page-title-xl" }, pageTitle),
    bannerSlot,
    statsRow,
    el("div", { className: "content-grid" }, cardsCol, aside),
    mobileBottomBar
  );
}
