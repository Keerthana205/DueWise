import {
  deleteDeadline,
  exportIcsFile,
  getSummary,
  listDeadlines,
  updateDeadline,
} from "../api.js";
import {
  el,
  formatCategoryLabel,
  formatDisplayDateTime,
  formatLongTodayKolkata,
  formatRelativeLabel,
  toKolkataDateInput,
  toKolkataTimeInput,
} from "../format.js";

function buildSkeletonList() {
  const makeRow = (w1, w2) =>
    el(
      "div",
      { className: "deadline-row" },
      el("span", { className: "skel-circle", "aria-hidden": "true" }),
      el(
        "div",
        { className: "skel-stack" },
        el("div", { className: "skel-bar", style: `width:${w1}%` }),
        el("div", { className: "skel-bar-sm", style: `width:${w2}%` })
      ),
      el("div", { className: "skel-tag" }),
      el("div", { className: "skel-due" })
    );

  return el(
    "div",
    { className: "list-card", "aria-live": "polite", "aria-label": "Loading deadlines" },
    el("div", { className: "group-header" }, el("div", { className: "skel-bar-sm", style: "width:80px" })),
    makeRow(52, 30),
    makeRow(64, 24),
    makeRow(48, 36)
  );
}

export function renderDeadlinesScreen({ navigate, refreshUsage }) {
  let activeCategory = null;
  let showCompleted = false;
  let editingId = null;

  const container = el("div", { className: "main-col" });
  const listSlot = el("section", { className: "content-primary", "aria-label": "Deadline list" });
  const summarySlot = el("div", { className: "panel" });
  const exportSlot = el("div", { className: "panel" });
  const headerSub = el("div", { className: "page-sub" }, `${formatLongTodayKolkata()}. Loading...`);
  const tabsBar = el("div", { className: "tabs-bar", role: "tablist", "aria-label": "Filter deadlines" });
  const statusBanner = el("div", { "aria-live": "polite", hidden: true });

  function renderTabs(counts) {
    tabsBar.textContent = "";
    const tabs = [
      { key: null, label: "All", count: counts.all },
      { key: "student", label: "Student", count: counts.student },
      { key: "work", label: "Work", count: counts.work },
      { key: "subscription", label: "Subscriptions", mobileLabel: "Subs", count: counts.subscription },
    ];

    for (const t of tabs) {
      const isActive = !showCompleted && activeCategory === t.key;
      const labelNode = t.mobileLabel
        ? el(
            "span",
            {},
            el("span", { className: "tab-label-desktop" }, `${t.label} `),
            el("span", { className: "tab-label-mobile" }, `${t.mobileLabel} `)
          )
        : el("span", {}, `${t.label} `);

      const btn = el(
        "button",
        {
          type: "button",
          className: `tab-btn${isActive ? " active" : ""}`,
          role: "tab",
          "aria-selected": String(isActive),
          "aria-label": t.mobileLabel ? t.label : null,
          onClick: () => {
            showCompleted = false;
            activeCategory = t.key;
            loadData();
          },
        },
        labelNode,
        t.count !== null ? el("span", { className: "tabular", style: "color:var(--muted);font-weight:500;" }, String(t.count)) : null
      );
      tabsBar.appendChild(btn);
    }

    const completedBtn = el(
      "button",
      {
        type: "button",
        className: `tab-btn tab-right${showCompleted ? " active" : ""}`,
        onClick: () => {
          showCompleted = !showCompleted;
          loadData();
        },
      },
      showCompleted ? "Show open" : "Show completed"
    );
    tabsBar.appendChild(completedBtn);
  }

  function buildEditRow(item) {
    const titleIn = el("input", { id: `ed-title-${item.id}`, className: "input input-sm", type: "text", value: item.title, maxlength: 120 });
    const dateIn = el("input", { id: `ed-date-${item.id}`, className: "input input-sm", type: "date", value: toKolkataDateInput(item.due_at) });
    const timeIn = el("input", { id: `ed-time-${item.id}`, className: "input input-sm", type: "time", value: toKolkataTimeInput(item.due_at, item.all_day) });
    const catIn = el(
      "select",
      { id: `ed-cat-${item.id}`, className: "select select-sm" },
      el("option", { value: "student", selected: item.category === "student" }, "Student"),
      el("option", { value: "work", selected: item.category === "work" }, "Work"),
      el("option", { value: "subscription", selected: item.category === "subscription" }, "Subscription"),
      el("option", { value: "other", selected: item.category === "other" }, "Other")
    );
    const errLine = el("div", { className: "row-meta", style: "color:var(--overdue);", role: "alert", hidden: true });

    const saveBtn = el("button", { type: "submit", className: "btn-primary" }, "Save");
    const cancelBtn = el(
      "button",
      {
        type: "button",
        className: "btn-secondary",
        onClick: () => {
          editingId = null;
          loadData();
        },
      },
      "Cancel"
    );
    const deleteBtn = el(
      "button",
      {
        type: "button",
        className: "btn-danger",
        style: "margin-left:auto;",
        onClick: async () => {
          deleteBtn.disabled = true;
          try {
            await deleteDeadline(item.id);
            editingId = null;
            await loadData();
          } catch (err) {
            errLine.textContent = err.detail || "Could not delete deadline.";
            errLine.hidden = false;
          } finally {
            deleteBtn.disabled = false;
          }
        },
      },
      "Delete"
    );

    return el(
      "form",
      {
        className: "deadline-row",
        style: "flex-direction:column;align-items:stretch;gap:12px;",
        onSubmit: async (e) => {
          e.preventDefault();
          errLine.hidden = true;
          saveBtn.disabled = true;
          try {
            await updateDeadline(item.id, {
              title: titleIn.value.trim(),
              due_date: dateIn.value,
              due_time: timeIn.value ? timeIn.value : null,
              category: catIn.value,
            });
            editingId = null;
            await loadData();
          } catch (err) {
            errLine.textContent = err.detail || "Could not update deadline.";
            errLine.hidden = false;
          } finally {
            saveBtn.disabled = false;
          }
        },
      },
      el(
        "div",
        { className: "review-fields", style: "margin-top:0;" },
        el("div", { className: "field field-sm review-field-title" }, el("label", { for: `ed-title-${item.id}` }, "Title"), titleIn),
        el("div", { className: "field field-sm review-field-date" }, el("label", { for: `ed-date-${item.id}` }, "Date"), dateIn),
        el("div", { className: "field field-sm review-field-time" }, el("label", { for: `ed-time-${item.id}` }, "Time"), timeIn),
        el("div", { className: "field field-sm review-field-cat" }, el("label", { for: `ed-cat-${item.id}` }, "Category"), catIn)
      ),
      errLine,
      el("div", { style: "display:flex;flex-wrap:wrap;gap:10px;" }, saveBtn, cancelBtn, deleteBtn)
    );
  }

  function buildDeadlineRow(item, groupKey) {
    if (editingId === item.id) {
      return buildEditRow(item);
    }

    const isDone = item.status === "done";
    const displayDue = formatDisplayDateTime(item.due_at, item.all_day);
    const relDue = isDone ? "completed" : formatRelativeLabel(item.due_at, item.all_day);
    const relClass = groupKey === "overdue" ? "overdue" : groupKey === "today" ? "today" : "";

    const toggleBtn = el(
      "button",
      {
        type: "button",
        className: "done-toggle",
        "aria-pressed": String(isDone),
        "aria-label": isDone ? `Mark ${item.title} as open` : `Mark ${item.title} as done`,
        onClick: async () => {
          toggleBtn.disabled = true;
          try {
            await updateDeadline(item.id, { status: isDone ? "open" : "done" });
            await loadData();
          } catch (err) {
            statusBanner.className = "panel-error";
            statusBanner.textContent = err.detail || "Could not update status.";
            statusBanner.hidden = false;
          }
        },
      },
      isDone ? el("span", { className: "done-dot" }) : null
    );

    const editBtn = el(
      "button",
      {
        type: "button",
        className: "btn-row-action",
        onClick: () => {
          editingId = item.id;
          loadData();
        },
      },
      "Edit"
    );

    const delBtn = el(
      "button",
      {
        type: "button",
        className: "btn-row-action",
        onClick: async () => {
          delBtn.disabled = true;
          try {
            await deleteDeadline(item.id);
            await loadData();
          } catch (err) {
            statusBanner.className = "panel-error";
            statusBanner.textContent = err.detail || "Could not delete deadline.";
            statusBanner.hidden = false;
          }
        },
      },
      "Delete"
    );

    return el(
      "div",
      { className: "deadline-row" },
      toggleBtn,
      el(
        "div",
        {
          className: "row-main",
          onClick: () => {
            if (window.innerWidth <= 899) {
              editingId = item.id;
              loadData();
            }
          },
        },
        el("div", { className: `row-title${isDone ? " is-done" : ""}` }, item.title),
        item.notes ? el("div", { className: "row-meta" }, item.notes) : null,
        el("div", { className: "row-mobile-meta" }, `${formatCategoryLabel(item.category)} · ${displayDue}`)
      ),
      el("span", { className: "category-tag" }, formatCategoryLabel(item.category)),
      el(
        "div",
        { className: "row-due" },
        el("div", { className: "row-due-date tabular" }, displayDue),
        el("div", { className: `row-due-rel ${relClass}` }, relDue)
      ),
      el("div", { className: "row-actions" }, editBtn, delBtn)
    );
  }

  function renderSummaryPanel(openCount) {
    summarySlot.textContent = "";
    const body = el("div", { style: "margin-top:12px;" });
    const genBtn = el(
      "button",
      {
        type: "button",
        className: "btn-secondary",
        onClick: async () => {
          genBtn.disabled = true;
          genBtn.textContent = "Generating...";
          body.textContent = "";
          try {
            const res = await getSummary();
            if (refreshUsage) await refreshUsage();
            const ol = el("ol", { className: "summary-list" });
            res.items.forEach((text, i) => {
              ol.appendChild(
                el(
                  "li",
                  { className: "summary-item" },
                  el("span", { className: "summary-num tabular" }, String(i + 1)),
                  el("span", {}, text)
                )
              );
            });
            body.appendChild(ol);
          } catch (err) {
            const box = el("div", {
              className: err.status === 429 ? "panel-notice" : "panel-error",
              style: "margin-top:8px;padding:14px;",
              role: "alert",
            });
            box.appendChild(el("div", { className: "panel-title" }, err.status === 429 ? "Daily limit reached" : "Summary unavailable"));
            box.appendChild(el("p", { className: "panel-body" }, err.detail || "Please try again later."));
            body.appendChild(box);
          } finally {
            genBtn.disabled = false;
            genBtn.textContent = "Generate summary";
          }
        },
      },
      "Generate summary"
    );

    summarySlot.appendChild(el("h2", {}, "What to do first"));
    summarySlot.appendChild(
      el("div", { className: "row-meta", style: "margin-top:2px;" }, `Summary of your ${openCount} open deadlines`)
    );
    summarySlot.appendChild(body);
    summarySlot.appendChild(el("div", { style: "margin-top:14px;" }, genBtn));
    summarySlot.appendChild(
      el(
        "div",
        { className: "panel-footer-note" },
        "Written by AI from titles, dates and categories only. Your pasted text is never part of it. Check it before relying on it."
      )
    );
  }

  function renderExportPanel() {
    exportSlot.textContent = "";
    const errText = el("div", { className: "row-meta", style: "color:var(--overdue);margin-top:8px;", hidden: true });
    const btn = el(
      "button",
      {
        type: "button",
        className: "btn-secondary",
        onClick: async () => {
          errText.hidden = true;
          btn.disabled = true;
          btn.textContent = "Downloading...";
          try {
            await exportIcsFile();
          } catch (err) {
            errText.textContent = err.detail || "Export failed.";
            errText.hidden = false;
          } finally {
            btn.disabled = false;
            btn.textContent = "Download .ics";
          }
        },
      },
      "Download .ics"
    );

    exportSlot.appendChild(el("h2", {}, "Calendar export"));
    exportSlot.appendChild(
      el(
        "p",
        { className: "panel-body", style: "margin:6px 0 14px;" },
        "Download open deadlines as an .ics file and import it into Google Calendar, Outlook or Apple Calendar."
      )
    );
    exportSlot.appendChild(btn);
    exportSlot.appendChild(errText);
  }

  async function loadData() {
    listSlot.textContent = "";
    listSlot.appendChild(buildSkeletonList());
    statusBanner.hidden = true;

    try {
      const [grouped, allOpen] = await Promise.all([
        listDeadlines({
          status: showCompleted ? "done" : "open",
          category: showCompleted ? null : activeCategory,
        }),
        listDeadlines({ status: "open" }),
      ]);

      const allOpenFlat = [
        ...allOpen.overdue,
        ...allOpen.today,
        ...allOpen.this_week,
        ...allOpen.later,
      ];
      const counts = {
        all: allOpenFlat.length,
        student: allOpenFlat.filter((d) => d.category === "student").length,
        work: allOpenFlat.filter((d) => d.category === "work").length,
        subscription: allOpenFlat.filter((d) => d.category === "subscription").length,
      };
      renderTabs(counts);
      headerSub.textContent = `${formatLongTodayKolkata()}. ${counts.all} open, ${allOpen.overdue.length} overdue.`;
      renderSummaryPanel(counts.all);
      renderExportPanel();

      listSlot.textContent = "";
      if (showCompleted) {
        if (grouped.done.length === 0) {
          listSlot.appendChild(
            el(
              "div",
              { className: "panel", style: "padding:28px 24px;" },
              el("div", { className: "panel-title", style: "font-size:18px;" }, "No completed deadlines"),
              el("p", { className: "panel-body" }, "Items you mark as done will appear here.")
            )
          );
          return;
        }
        const card = el("div", { className: "list-card" });
        card.appendChild(
          el("div", { className: "group-header" }, el("span", {}, "Completed"), el("span", { className: "tabular" }, String(grouped.done.length)))
        );
        for (const item of grouped.done) {
          card.appendChild(buildDeadlineRow(item, "done"));
        }
        listSlot.appendChild(card);
        return;
      }

      const sections = [
        { key: "overdue", label: "Overdue", items: grouped.overdue },
        { key: "today", label: "Today", items: grouped.today },
        { key: "this_week", label: "This week", items: grouped.this_week },
        { key: "later", label: "Later", items: grouped.later },
      ].filter((s) => s.items.length > 0);

      if (sections.length === 0) {
        listSlot.appendChild(
          el(
            "div",
            { className: "panel", style: "padding:28px 24px;" },
            el("div", { className: "panel-title", style: "font-size:18px;" }, "No deadlines yet"),
            el(
              "p",
              { className: "panel-body", style: "max-width:420px;margin-bottom:18px;" },
              "Paste the last message that mentioned a due date, an exam or a renewal. You will see what DueWise found before anything is saved."
            ),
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

      const card = el("div", { className: "list-card" });
      for (const sec of sections) {
        card.appendChild(
          el(
            "div",
            { className: `group-header ${sec.key}` },
            el("span", {}, sec.label),
            el("span", { className: "tabular" }, String(sec.items.length))
          )
        );
        for (const item of sec.items) {
          card.appendChild(buildDeadlineRow(item, sec.key));
        }
      }
      listSlot.appendChild(card);
    } catch (err) {
      if (err.status === 401) return;
      listSlot.textContent = "";
      listSlot.appendChild(
        el(
          "div",
          { className: "panel-error", role: "alert", "aria-live": "assertive" },
          el("div", { className: "panel-title" }, "Could not load deadlines"),
          el("p", { className: "panel-body" }, err.detail || "The server is unavailable right now."),
          el(
            "div",
            { className: "panel-actions" },
            el("button", { type: "button", className: "btn-primary", onClick: () => loadData() }, "Try again")
          )
        )
      );
    }
  }

  const header = el(
    "header",
    { className: "page-header" },
    el("div", {}, el("h1", {}, "Deadlines"), headerSub),
    el(
      "div",
      { className: "header-actions" },
      el("a", { href: "#/add", className: "btn-primary" }, "Add from text"),
      el("a", { href: "#/manual", className: "btn-secondary" }, "Add manually")
    )
  );

  const rail = el("aside", { className: "content-rail", "aria-label": "Summary and export" }, summarySlot, exportSlot);

  container.appendChild(header);
  container.appendChild(statusBanner);
  container.appendChild(tabsBar);
  container.appendChild(el("div", { className: "content-grid" }, listSlot, rail));

  loadData();
  return container;
}
