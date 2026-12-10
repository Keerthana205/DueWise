import { createDeadlines } from "../api.js";
import { APP_TIMEZONE, el } from "../format.js";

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

export function renderReviewScreen(mode, { reviewItems, setReviewItems, navigate }) {
  const isManual = mode === "manual";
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

  const cardsCol = el("section", { className: "content-primary", "aria-label": isManual ? "Manual deadline" : "Extracted deadlines" });
  const aside = el("aside", { className: "content-rail panel", "aria-label": "Save" });
  const errorBox = el("div", { className: "panel-error", role: "alert", "aria-live": "assertive", hidden: true });

  function renderAll() {
    cardsCol.textContent = "";
    aside.textContent = "";

    if (!isManual && drafts.length === 0) {
      cardsCol.appendChild(
        el(
          "div",
          { className: "panel" },
          el("div", { className: "panel-title" }, "No deadlines to review"),
          el("p", { className: "panel-body" }, "Paste a message or add a deadline manually."),
          el(
            "div",
            { className: "panel-actions" },
            el("a", { href: "#/add", className: "btn-primary" }, "Add from text"),
            el("a", { href: "#/manual", className: "btn-secondary" }, "Add manually")
          )
        )
      );
      return;
    }

    cardsCol.appendChild(errorBox);

    drafts.forEach((draft, idx) => {
      const lowConf = !isManual && draft.confidence < 0.7;
      const card = el("div", { className: `review-card${lowConf ? " low-confidence" : ""}` });

      const removeBtn =
        drafts.length > 1
          ? el(
              "button",
              {
                type: "button",
                className: "btn-row-action",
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
          { className: "review-card-head" },
          el("span", {}, isManual ? "New deadline" : `Deadline ${idx + 1}`),
          el(
            "div",
            { style: "display:flex;align-items:center;gap:10px;" },
            lowConf
              ? el("span", { className: "low-conf-label" }, "Low confidence, please check")
              : !isManual
                ? el("span", {}, "Matched in text")
                : null,
            removeBtn
          )
        )
      );

      const titleIn = el("input", {
        id: `rev-title-${idx}`,
        className: "input input-sm",
        type: "text",
        value: draft.title,
        maxlength: 120,
        required: true,
      });
      titleIn.addEventListener("input", () => {
        draft.title = titleIn.value;
      });

      const dateIn = el("input", {
        id: `rev-date-${idx}`,
        className: `input input-sm${lowConf ? " input-error" : ""}`,
        type: "date",
        value: draft.due_date,
        required: true,
      });
      dateIn.addEventListener("input", () => {
        draft.due_date = dateIn.value;
      });

      const timeIn = el("input", {
        id: `rev-time-${idx}`,
        className: "input input-sm",
        type: "time",
        value: draft.due_time,
      });
      timeIn.addEventListener("input", () => {
        draft.due_time = timeIn.value;
      });

      const catIn = el(
        "select",
        { id: `rev-cat-${idx}`, className: "select select-sm" },
        el("option", { value: "student", selected: draft.category === "student" }, "Student"),
        el("option", { value: "work", selected: draft.category === "work" }, "Work"),
        el("option", { value: "subscription", selected: draft.category === "subscription" }, "Subscription"),
        el("option", { value: "other", selected: draft.category === "other" }, "Other")
      );
      catIn.addEventListener("change", () => {
        draft.category = catIn.value;
      });

      const prioIn = el(
        "select",
        { id: `rev-prio-${idx}`, className: "select select-sm" },
        el("option", { value: "high", selected: draft.priority === "high" }, "High"),
        el("option", { value: "medium", selected: draft.priority === "medium" }, "Medium"),
        el("option", { value: "low", selected: draft.priority === "low" }, "Low")
      );
      prioIn.addEventListener("change", () => {
        draft.priority = prioIn.value;
      });

      const notesIn = el("input", {
        id: `rev-notes-${idx}`,
        className: "input input-sm",
        type: "text",
        value: draft.notes,
        maxlength: 500,
        placeholder: "Optional notes",
      });
      notesIn.addEventListener("input", () => {
        draft.notes = notesIn.value;
      });

      card.appendChild(
        el(
          "div",
          { className: "review-fields" },
          el("div", { className: "field field-sm review-field-title" }, el("label", { for: `rev-title-${idx}` }, "Title"), titleIn),
          el("div", { className: "field field-sm review-field-date" }, el("label", { for: `rev-date-${idx}` }, "Date"), dateIn),
          el("div", { className: "field field-sm review-field-time" }, el("label", { for: `rev-time-${idx}` }, "Time"), timeIn),
          el("div", { className: "field field-sm review-field-cat" }, el("label", { for: `rev-cat-${idx}` }, "Category"), catIn),
          el("div", { className: "field field-sm review-field-cat" }, el("label", { for: `rev-prio-${idx}` }, "Priority"), prioIn),
          el("div", { className: "field field-sm review-field-title" }, el("label", { for: `rev-notes-${idx}` }, "Notes"), notesIn)
        )
      );

      if (draft.source_snippet) {
        card.appendChild(
          el("div", { className: "review-snippet" }, `From your text: "${draft.source_snippet}"`)
        );
      }

      cardsCol.appendChild(card);
    });

    const saveLabel = isManual
      ? "Save deadline"
      : `Save ${drafts.length} ${drafts.length === 1 ? "deadline" : "deadlines"}`;

    const saveBtn = el(
      "button",
      {
        type: "button",
        className: "btn-primary btn-block",
        onClick: async () => {
          errorBox.hidden = true;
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

          saveBtn.disabled = true;
          saveBtn.textContent = "Saving...";
          try {
            const payload = drafts.map((d) => ({
              title: d.title.trim(),
              due_date: d.due_date,
              due_time: d.due_time ? d.due_time : null,
              category: d.category,
              priority: d.priority,
              notes: d.notes.trim() || null,
            }));
            await createDeadlines(payload);
            setReviewItems([]);
            navigate("#/deadlines");
          } catch (err) {
            if (err.status === 401) return;
            errorBox.textContent = err.detail || "Could not save deadlines.";
            errorBox.hidden = false;
          } finally {
            saveBtn.disabled = false;
            saveBtn.textContent = saveLabel;
          }
        },
      },
      saveLabel
    );

    aside.appendChild(el("h2", {}, "Save to your list"));
    aside.appendChild(
      el(
        "p",
        { className: "panel-body" },
        isManual
          ? "This deadline will be saved directly to your list."
          : `${drafts.length} ${drafts.length === 1 ? "deadline" : "deadlines"} will be added. Edit any field first or remove an item you do not want.`
      )
    );
    aside.appendChild(
      el(
        "div",
        { style: "display:flex;flex-direction:column;gap:10px;margin-top:14px;" },
        saveBtn,
        el("a", { href: isManual ? "#/deadlines" : "#/add", className: "btn-secondary btn-block" }, isManual ? "Cancel" : "Discard and go back")
      )
    );
    if (!isManual) {
      aside.appendChild(
        el(
          "div",
          { className: "panel-footer-note" },
          "Extracted by AI. It can misread dates, so check each one. Only the fields above are saved, not your pasted text."
        )
      );
    }
  }

  renderAll();

  return el(
    "div",
    { className: "main-col" },
    el(
      "header",
      { className: "page-header" },
      el(
        "div",
        {},
        el("h1", {}, isManual ? "Add manually" : "Review deadlines"),
        el(
          "div",
          { className: "page-sub" },
          isManual
            ? "Add a deadline without using the AI service."
            : `${drafts.length} found in your text. Nothing is saved until you confirm.`
        )
      ),
      el("a", { href: isManual ? "#/deadlines" : "#/add", className: "btn-link" }, isManual ? "Back to deadlines" : "Back to text")
    ),
    el("div", { className: "content-grid" }, cardsCol, aside)
  );
}
