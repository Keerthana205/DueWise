import {
  deleteDeadline,
  exportIcsFile,
  getSummary,
  listDeadlines,
  updateDeadline,
} from "../api.js";
import {
  createCheckIcon,
  createConcentricCircles,
  createDownloadIcon,
  createPlusCircle,
  createRefreshIcon,
  el,
  formatCategoryLabel,
  formatMobileRelativeLabel,
  formatRelativeLabel,
  isDueWiseDailyLimitError,
} from "../format.js";

let cachedSummary = null;
let summaryEpoch = 0;

export function clearCachedSummary() {
  cachedSummary = null;
  summaryEpoch += 1;
}

export function getSummaryEpoch() {
  return summaryEpoch;
}

function buildListSkeleton() {
  const row = (w1, w2) =>
    el(
      "div",
      { className: "skel-row" },
      el("span", { className: "skel-circle", "aria-hidden": "true" }),
      el(
        "div",
        { className: "skel-stack" },
        el("div", { className: `skel-bar w-${w1}` }),
        el("div", { className: `skel-bar-sm w-${w2}` })
      ),
      el("div", { className: "skel-right" })
    );

  return el(
    "div",
    { className: "skel-card", "aria-live": "polite", "aria-label": "Loading deadlines" },
    row(56, 30),
    row(68, 26),
    row(44, 34)
  );
}

export function renderDeadlinesScreen({
  navigate,
  refreshUsage,
  usage = { used: 0, limit: 30 },
  updateSidebarBadges,
  deadlinesCache = { groupedOpen: null, doneItems: null },
  cacheDeadlines,
  consumeBanner,
}) {
  let activeCategory = null;
  let showCompleted = false;
  let confirmDeleteId = null;
  let mobileMenuId = null;
  let countdownInterval = null;
  let cachedGroupedOpen = deadlinesCache.groupedOpen || null;
  let cachedDoneItems = deadlinesCache.doneItems || null;
  let hasLoadedOnce = Boolean(cachedGroupedOpen);
  const filterPillMap = new Map();
  const showCompletedBtns = [];
  let completedWrapEl = null;
  let completedRemoveTimer = null;

  function prefersReducedMotion() {
    return (
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  const container = el("main", { className: "main-col" });
  const bannerSlot = el("div", { role: "status", "aria-live": "polite", hidden: true });
  const filtersRow = el("div", { className: "filters-row", role: "tablist", "aria-label": "Filter deadlines" });
  const mobileControlsRow = el("div", { className: "mobile-controls-row" });
  const listSlot = el("section", { className: "content-primary", "aria-label": "Deadline list" });
  const railSlot = el("aside", { className: "content-rail", "aria-label": "Next due and summary" });

  function showBanner(text, isError = false) {
    bannerSlot.textContent = "";
    bannerSlot.className = isError ? "status-banner-error" : "status-banner";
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

  const initialBanner = consumeBanner ? consumeBanner() : null;
  if (initialBanner) {
    showBanner(initialBanner.text, initialBanner.isError);
  }

  function clearCountdown() {
    if (countdownInterval !== null) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
  }

  function syncShowCompletedButtons() {
    for (const btn of showCompletedBtns) {
      btn.setAttribute("aria-pressed", String(showCompleted));
    }
  }

  function setShowCompleted(nextVal) {
    if (showCompleted === nextVal) return;
    showCompleted = nextVal;
    syncShowCompletedButtons();
    if (showCompleted && cachedDoneItems === null) {
      fetchDoneItems();
    } else {
      syncCompletedSection({ animate: true });
    }
  }

  function buildShowCompletedToggle(idSuffix) {
    const toggleBtn = el(
      "button",
      {
        type: "button",
        className: "switch-pill",
        "aria-labelledby": `show-completed-lbl-${idSuffix}`,
        "aria-pressed": String(showCompleted),
        onClick: () => setShowCompleted(!showCompleted),
      },
      el("span", { className: "switch-knob" })
    );
    showCompletedBtns.push(toggleBtn);
    return el(
      "div",
      { className: "show-completed-wrap" },
      el("span", { id: `show-completed-lbl-${idSuffix}` }, "Show completed"),
      toggleBtn
    );
  }

  function syncFilterPills(counts) {
    const countByKey = counts
      ? {
        all: counts.all,
        student: counts.student,
        work: counts.work,
        subscription: counts.subscription,
        other: counts.other,
      }
      : null;

    if (countByKey && activeCategory && countByKey[activeCategory] === 0) {
      activeCategory = null;
    }

    for (const [key, entry] of filterPillMap.entries()) {
      const isActive = activeCategory === key;
      entry.btn.className = `filter-pill${isActive ? " active" : ""}`;
      entry.btn.setAttribute("aria-pressed", String(isActive));
      if (entry.badge) {
        entry.badge.className = `badge-circle tabular ${isActive ? "badge-amber" : "badge-chip"}`;
        if (countByKey) {
          const countKey = key === null ? "all" : key;
          entry.badge.textContent = String(countByKey[countKey]);
        }
      }
      if (countByKey && key !== null) {
        entry.btn.hidden = countByKey[key] === 0;
      }
    }
  }

  function renderFilters(counts) {
    if (filterPillMap.size > 0) {
      syncFilterPills(counts);
      return;
    }

    filtersRow.textContent = "";
    mobileControlsRow.textContent = "";

    const tabs = [
      { key: null, label: "All", count: counts.all },
      { key: "student", label: "Student", count: counts.student },
      { key: "work", label: "Work", count: counts.work },
      { key: "subscription", label: "Subscriptions", mobileLabel: "Subs", count: counts.subscription },
      { key: "other", label: "Other", count: counts.other },
    ];

    for (const t of tabs) {
      const isActive = activeCategory === t.key;
      const badgeClass = isActive ? "badge-amber" : "badge-chip";
      const labelNode = t.mobileLabel
        ? el(
          "span",
          {},
          el("span", { className: "tab-label-desktop" }, t.label),
          el("span", { className: "tab-label-mobile" }, t.mobileLabel)
        )
        : el("span", {}, t.label);

      const badgeEl = t.key === null
        ? null
        : el("span", { className: `badge-circle tabular ${badgeClass}` }, String(t.count));
      const pillBtn = el(
        "button",
        {
          type: "button",
          className: `filter-pill${isActive ? " active" : ""}`,
          hidden: t.key !== null && t.count === 0,
          "aria-pressed": String(isActive),
          "aria-label": t.mobileLabel ? t.label : null,
          onClick: () => {
            if (activeCategory === t.key) return;
            activeCategory = t.key;
            syncFilterPills(null);
            renderListFromCache();
          },
        },
        labelNode,
        badgeEl
      );

      filterPillMap.set(t.key, { btn: pillBtn, badge: badgeEl });
      filtersRow.appendChild(pillBtn);
    }

    filtersRow.appendChild(buildShowCompletedToggle("desktop"));

    mobileControlsRow.appendChild(
      el("a", { href: "#/manual", className: "btn-pill btn-outline-teal" }, "Add manually")
    );
    mobileControlsRow.appendChild(buildShowCompletedToggle("mobile"));
  }

  function buildDeadlineCard(item, groupKey) {
    const isDone = item.status === "done";
    const chip = formatDateChipFromIso(item.due_at);
    const chipClass =
      groupKey === "overdue" ? "overdue" : groupKey === "today" ? "today" : "";
    const relText = isDone ? "completed" : formatRelativeLabel(item.due_at, item.all_day);
    const mobileRelText = isDone ? "completed" : formatMobileRelativeLabel(item.due_at, item.all_day);

    const rowWrap = el("div", { className: "deadline-row-anim" });
    const rowInner = el("div", { className: "deadline-row-anim-inner" });

    const toggleBtn = el(
      "button",
      {
        type: "button",
        className: "done-circle-btn",
        "aria-pressed": String(isDone),
        "aria-label": isDone ? "Reopen" : "Mark done",
        onClick: async (e) => {
          e.stopPropagation();
          toggleBtn.disabled = true;
          try {
            await updateDeadline(item.id, { status: isDone ? "open" : "done" });
            clearCachedSummary();
            cachedDoneItems = null;
            deadlinesCache.doneItems = null;
            const reduced = prefersReducedMotion();
            if (!reduced) {
              rowWrap.classList.add("is-collapsed");
              await new Promise((r) => setTimeout(r, 200));
            }
            await loadData({ background: true });
          } catch (err) {
            toggleBtn.disabled = false;
            showBanner(err.detail || "Could not update status.", true);
          }
        },
      },
      isDone ? createCheckIcon() : null
    );

    const relNode =
      groupKey === "overdue"
        ? el("div", { className: "row-rel-red" }, relText)
        : el("span", { className: `row-rel-chip${groupKey === "today" ? " row-rel-teal" : ""}` }, relText);

    const mobileRelNode =
      groupKey === "overdue"
        ? el("span", { className: "row-rel-red" }, mobileRelText)
        : el("span", { className: `row-rel-chip${groupKey === "today" ? " row-rel-teal" : ""}` }, mobileRelText);

    const isConfirmingDelete = confirmDeleteId === item.id;
    const desktopActions = isConfirmingDelete
      ? el(
        "div",
        { className: "row-desktop-actions delete-confirm-inline" },
        el("span", { className: "delete-confirm-text" }, "Delete this deadline?"),
        el(
          "button",
          {
            type: "button",
            className: "btn-micro btn-micro-red",
            onClick: async (e) => {
              e.stopPropagation();
              try {
                await deleteDeadline(item.id);
                clearCachedSummary();
                confirmDeleteId = null;
                cachedDoneItems = null;
                deadlinesCache.doneItems = null;
                await loadData();
              } catch (err) {
                showBanner(err.detail || "Could not delete deadline.", true);
              }
            },
          },
          "Delete"
        ),
        el(
          "button",
          {
            type: "button",
            className: "btn-micro",
            onClick: (e) => {
              e.stopPropagation();
              confirmDeleteId = null;
              renderListFromCache();
            },
          },
          "Keep"
        )
      )
      : el(
        "div",
        { className: "row-desktop-actions" },
        el(
          "button",
          {
            type: "button",
            className: "btn-micro btn-micro-edit",
            onClick: (e) => {
              e.stopPropagation();
              navigate(`#/edit/${item.id}`);
            },
          },
          "Edit"
        ),
        el(
          "button",
          {
            type: "button",
            className: "btn-micro btn-micro-delete",
            onClick: (e) => {
              e.stopPropagation();
              confirmDeleteId = item.id;
              renderListFromCache();
            },
          },
          "Delete"
        )
      );

    const card = el(
      "div",
      {
        className: `deadline-card${isConfirmingDelete ? " is-confirming" : ""}`,
        onClick: () => {
          if (window.innerWidth <= 899) {
            mobileMenuId = mobileMenuId === item.id ? null : item.id;
            confirmDeleteId = null;
            renderListFromCache();
          }
        },
      },
      el(
        "div",
        { className: `date-chip tabular ${chipClass}` },
        el("span", { className: "date-chip-day" }, chip.day),
        el("span", { className: "date-chip-mon" }, chip.month)
      ),
      el(
        "div",
        { className: "row-main" },
        el("div", { className: `row-title${isDone ? " is-done" : ""}` }, item.title),
        el(
          "div",
          { className: "row-tags" },
          el("span", { className: "cat-pill" }, formatCategoryLabel(item.category)),
          item.priority === "high" ? el("span", { className: "high-pill" }, "High") : null,
          item.notes ? el("span", { className: "notes-inline" }, item.notes) : null
        )
      ),
      el(
        "div",
        { className: "row-right" },
        relNode,
        desktopActions
      ),
      el("div", { className: "row-mobile-rel" }, mobileRelNode),
      toggleBtn
    );

    if (mobileMenuId === item.id) {
      const mobileActions =
        confirmDeleteId === item.id
          ? el(
            "div",
            { className: "mobile-row-actions mobile-row-actions-bar" },
            el("span", { className: "delete-confirm-text" }, "Delete this deadline?"),
            el(
              "button",
              {
                type: "button",
                className: "btn-pill btn-danger",
                onClick: async () => {
                  try {
                    await deleteDeadline(item.id);
                    clearCachedSummary();
                    confirmDeleteId = null;
                    mobileMenuId = null;
                    cachedDoneItems = null;
                    deadlinesCache.doneItems = null;
                    await loadData();
                  } catch (err) {
                    showBanner(err.detail || "Could not delete deadline.", true);
                  }
                },
              },
              "Delete"
            ),
            el(
              "button",
              {
                type: "button",
                className: "btn-pill btn-outline-line",
                onClick: () => {
                  confirmDeleteId = null;
                  renderListFromCache();
                },
              },
              "Keep"
            )
          )
          : el(
            "div",
            { className: "mobile-row-actions mobile-row-actions-bar" },
            el(
              "button",
              {
                type: "button",
                className: "btn-pill btn-teal",
                onClick: async () => {
                  await updateDeadline(item.id, { status: isDone ? "open" : "done" });
                  clearCachedSummary();
                  mobileMenuId = null;
                  cachedDoneItems = null;
                  deadlinesCache.doneItems = null;
                  await loadData();
                },
              },
              isDone ? "Mark open" : "Mark done"
            ),
            el(
              "button",
              {
                type: "button",
                className: "btn-pill btn-outline-blue",
                onClick: () => {
                  mobileMenuId = null;
                  navigate(`#/edit/${item.id}`);
                },
              },
              "Edit"
            ),
            el(
              "button",
              {
                type: "button",
                className: "btn-pill btn-outline-red",
                onClick: () => {
                  confirmDeleteId = item.id;
                  renderListFromCache();
                },
              },
              "Delete"
            )
          );
      rowInner.appendChild(el("div", { className: "flex-col-gap-6" }, card, mobileActions));
      rowWrap.appendChild(rowInner);
      return rowWrap;
    }

    rowInner.appendChild(card);
    rowWrap.appendChild(rowInner);
    return rowWrap;
  }

  function renderRail(allOpenFlat) {
    clearCountdown();
    railSlot.textContent = "";

    const doFirstCard = el("div", { className: "do-first-card" });
    doFirstCard.appendChild(createConcentricCircles("tr", 180));
    const inner = el("div", { className: "do-first-inner" });

    const bodySlot = el("div", { className: "flex-col-gap-12" });

    const retryBtn = el(
      "button",
      {
        type: "button",
        className: "do-first-retry-btn",
        hidden: cachedSummary === null,
        "aria-label": "Retry AI suggestions",
        onClick: () => fetchAndPaintSummary(retryBtn),
      },
      createRefreshIcon(),
      "Retry"
    );

    inner.appendChild(
      el(
        "div",
        { className: "do-first-head" },
        el("span", { className: "do-first-eyebrow" }, "Do first"),
        retryBtn
      )
    );

    async function fetchAndPaintSummary(triggerBtn) {
      const epoch = summaryEpoch;
      if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.textContent = triggerBtn === retryBtn ? "Retrying..." : "Loading...";
      }
      retryBtn.disabled = true;
      try {
        const res = await getSummary();
        if (epoch !== summaryEpoch) return;
        if (refreshUsage) await refreshUsage();
        if (epoch !== summaryEpoch) return;
        cachedSummary = res.items || [];
        retryBtn.hidden = false;
        paintSummary(cachedSummary);
      } catch (err) {
        if (err.status === 401 || epoch !== summaryEpoch) return;
        if (refreshUsage) await refreshUsage();
        if (epoch !== summaryEpoch) return;
        retryBtn.hidden = false;
        bodySlot.textContent = "";
        const errTitle = isDueWiseDailyLimitError(err)
          ? "Daily limit reached"
          : err.status === 429
            ? "AI service is busy"
            : "Summary unavailable";
        bodySlot.appendChild(
          el(
            "div",
            { className: "error-card do-first-err-box", role: "alert" },
            el("div", { className: "card-title-16" }, errTitle),
            el("p", { className: "do-first-err-msg" }, err.detail || "Please try again later.")
          )
        );
      } finally {
        if (triggerBtn && triggerBtn !== retryBtn) {
          triggerBtn.disabled = false;
        }
        retryBtn.disabled = false;
        retryBtn.textContent = "";
        retryBtn.appendChild(createRefreshIcon());
        retryBtn.appendChild(document.createTextNode("Retry"));
      }
    }

    function paintSummary(items) {
      bodySlot.textContent = "";
      if (!items || items.length === 0) return;

      const first = items[0];
      bodySlot.appendChild(el("h2", { className: "do-first-lead" }, first));

      // Show overdue pill ONLY if the first summary item matches a deadline title
      const loweredFirst = first.toLowerCase();
      const matched = allOpenFlat.find((d) => loweredFirst.includes(d.title.toLowerCase()));
      if (matched && new Date(matched.due_at).getTime() < Date.now()) {
        bodySlot.appendChild(
          el("span", { className: "do-first-pill" }, formatRelativeLabel(matched.due_at, matched.all_day))
        );
      }

      if (items.length > 1) {
        bodySlot.appendChild(el("div", { className: "do-first-divider" }));
        const ol = el("ol", { className: "do-first-list" });
        items.slice(1).forEach((text, i) => {
          ol.appendChild(
            el(
              "li",
              {},
              el("span", { className: "do-first-num tabular" }, String(i + 2)),
              el("span", {}, text)
            )
          );
        });
        bodySlot.appendChild(ol);
      }
      bodySlot.appendChild(
        el("div", { className: "do-first-foot" }, "Written by AI from titles and dates only.")
      );
    }

    if (cachedSummary) {
      paintSummary(cachedSummary);
    } else {
      const getBtn = el(
        "button",
        {
          type: "button",
          className: "btn-pill btn-amber",
          onClick: () => fetchAndPaintSummary(getBtn),
        },
        "Get my priorities"
      );
      bodySlot.appendChild(getBtn);
      const remaining = Math.max(0, (usage ? usage.limit : 30) - (usage ? usage.used : 0));
      bodySlot.appendChild(
        el(
          "div",
          { className: "do-first-foot" },
          `This uses 1 AI request. You have ${remaining} left.`
        )
      );
    }

    inner.appendChild(bodySlot);
    doFirstCard.appendChild(inner);
    railSlot.appendChild(doFirstCard);

    const exportBtn = el(
      "button",
      {
        type: "button",
        className: "btn-pill btn-outline-line self-start",
        onClick: async () => {
          exportBtn.disabled = true;
          exportBtn.textContent = "Exporting...";
          try {
            await exportIcsFile();
            showBanner("Calendar file downloaded.", false);
          } catch (_err) {
            showBanner("Could not export the calendar file. Try again.", true);
          } finally {
            exportBtn.disabled = false;
            exportBtn.textContent = "";
            exportBtn.appendChild(createDownloadIcon());
            exportBtn.appendChild(document.createTextNode("Export .ics"));
          }
        },
      },
      createDownloadIcon(),
      "Export .ics"
    );
    railSlot.appendChild(exportBtn);
  }

  function buildCompletedSectionNode() {
    const filterByCat = (items) =>
      activeCategory ? items.filter((d) => d.category === activeCategory) : items;
    const doneItems = filterByCat(cachedDoneItems || []);
    const compSec = el("div", { className: "group-section" });
    compSec.appendChild(
      el(
        "div",
        { className: "group-heading-row" },
        el("span", { className: "group-heading-label" }, "Completed"),
        el("span", { className: "badge-circle badge-teal tabular" }, String(doneItems.length)),
        el("div", { className: "group-rule" })
      )
    );
    if (doneItems.length === 0) {
      compSec.appendChild(
        el(
          "div",
          { className: "surface-card" },
          el("div", { className: "card-title-16" }, "Nothing completed yet")
        )
      );
    } else {
      for (const item of doneItems) {
        compSec.appendChild(buildDeadlineCard(item, "done"));
      }
    }
    return compSec;
  }

  function syncCompletedSection({ animate = false } = {}) {
    if (completedRemoveTimer) {
      clearTimeout(completedRemoveTimer);
      completedRemoveTimer = null;
    }
    const reduced = prefersReducedMotion();

    if (showCompleted) {
      if (cachedDoneItems === null) return;
      const emptyCard = listSlot.querySelector(".empty-teal-card");
      if (emptyCard) emptyCard.remove();

      const compSec = buildCompletedSectionNode();
      if (!completedWrapEl || !completedWrapEl.parentNode) {
        const useAnim = animate && !reduced;
        completedWrapEl = el(
          "div",
          { className: useAnim ? "completed-anim is-collapsed" : "completed-anim" },
          el("div", { className: "completed-anim-inner" }, compSec)
        );
        listSlot.appendChild(completedWrapEl);
        if (useAnim) {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              if (completedWrapEl) completedWrapEl.classList.remove("is-collapsed");
            });
          });
        }
      } else {
        const inner = completedWrapEl.firstElementChild;
        if (inner) {
          inner.textContent = "";
          inner.appendChild(compSec);
        }
        completedWrapEl.classList.remove("is-collapsed");
      }
      return;
    }

    if (completedWrapEl) {
      const target = completedWrapEl;
      if (animate && !reduced) {
        target.classList.add("is-collapsed");
        completedRemoveTimer = setTimeout(() => {
          completedRemoveTimer = null;
          if (target.parentNode) target.remove();
          if (completedWrapEl === target) completedWrapEl = null;
          if (listSlot.children.length === 0) {
            renderListFromCache();
          }
        }, 200);
      } else {
        target.remove();
        completedWrapEl = null;
        if (listSlot.children.length === 0) {
          renderListFromCache();
        }
      }
    }
  }

  function renderListFromCache() {
    if (!cachedGroupedOpen) return;

    if (completedRemoveTimer) {
      clearTimeout(completedRemoveTimer);
      completedRemoveTimer = null;
    }
    completedWrapEl = null;

    const filterByCat = (items) =>
      activeCategory ? items.filter((d) => d.category === activeCategory) : items;

    const sections = [
      { key: "overdue", label: "Overdue", items: filterByCat(cachedGroupedOpen.overdue) },
      { key: "today", label: "Today", items: filterByCat(cachedGroupedOpen.today) },
      { key: "this_week", label: "This week", items: filterByCat(cachedGroupedOpen.this_week) },
      { key: "later", label: "Later", items: filterByCat(cachedGroupedOpen.later) },
    ].filter((s) => s.items.length > 0);

    const prevHeight = listSlot.offsetHeight;
    if (prevHeight > 0) {
      listSlot.style.minHeight = `${prevHeight}px`;
    }

    listSlot.textContent = "";

    if (sections.length === 0 && !showCompleted) {
      listSlot.appendChild(
        el(
          "div",
          { className: "empty-teal-card" },
          el("h2", { className: "empty-teal-title" }, "No deadlines yet"),
          el(
            "a",
            { href: "#/add", className: "btn-pill btn-amber" },
            createPlusCircle("teal"),
            "Add from text"
          )
        )
      );
      requestAnimationFrame(() => {
        listSlot.style.minHeight = "";
      });
      return;
    }

    for (const sec of sections) {
      const secEl = el("div", { id: `group-${sec.key}`, className: "group-section" });
      const badgeClass =
        sec.key === "overdue" ? "badge-red" : sec.key === "today" ? "badge-amber" : "badge-teal";
      secEl.appendChild(
        el(
          "div",
          { className: "group-heading-row" },
          el("span", { className: `group-heading-label ${sec.key === "overdue" ? "overdue" : ""}` }, sec.label),
          el("span", { className: `badge-circle tabular ${badgeClass}` }, String(sec.items.length)),
          el("div", { className: "group-rule" })
        )
      );
      for (const item of sec.items) {
        secEl.appendChild(buildDeadlineCard(item, sec.key));
      }
      listSlot.appendChild(secEl);
    }

    if (showCompleted && cachedDoneItems !== null) {
      syncCompletedSection({ animate: false });
    }

    requestAnimationFrame(() => {
      listSlot.style.minHeight = "";
    });
  }

  function buildRailSkeleton() {
    return [
      el("div", { className: "rail-skel-do-first", "aria-hidden": "true" }),
      el("div", { className: "rail-skel-btn", "aria-hidden": "true" }),
    ];
  }

  function paintFromCache() {
    if (!cachedGroupedOpen) return;
    const allOpen = cachedGroupedOpen;
    const allOpenFlat = [
      ...allOpen.overdue,
      ...allOpen.today,
      ...allOpen.this_week,
      ...allOpen.later,
    ];
    if (cacheDeadlines) {
      cacheDeadlines(allOpenFlat);
      if (cachedDoneItems && cachedDoneItems.length > 0) {
        cacheDeadlines(cachedDoneItems);
      }
    }

    const counts = {
      all: allOpenFlat.length,
      student: allOpenFlat.filter((d) => d.category === "student").length,
      work: allOpenFlat.filter((d) => d.category === "work").length,
      subscription: allOpenFlat.filter((d) => d.category === "subscription").length,
      other: allOpenFlat.filter((d) => d.category === "other").length,
    };

    if (updateSidebarBadges) {
      updateSidebarBadges({
        open: allOpenFlat.length,
        today: allOpen.today.length,
        overdue: allOpen.overdue.length,
      });
    }
    renderFilters(counts);
    renderRail(allOpenFlat);
    renderListFromCache();
  }

  async function fetchDoneItems() {
    try {
      const groupedDone = await listDeadlines({ status: "done" });
      cachedDoneItems = groupedDone.done || [];
      deadlinesCache.doneItems = cachedDoneItems;
      if (cacheDeadlines && cachedDoneItems.length > 0) {
        cacheDeadlines(cachedDoneItems);
      }
      if (showCompleted) {
        syncCompletedSection({ animate: true });
      }
    } catch (err) {
      if (err.status === 401) return;
      showBanner(err.detail || "Could not load completed deadlines.", true);
    }
  }

  async function loadData({ background = false } = {}) {
    if (!background) {
      if (!hasLoadedOnce) {
        listSlot.textContent = "";
        listSlot.appendChild(buildListSkeleton());
      } else {
        listSlot.classList.add("is-updating");
      }
    }

    const prevOpenJson = cachedGroupedOpen ? JSON.stringify(cachedGroupedOpen) : null;
    const prevDoneJson = cachedDoneItems ? JSON.stringify(cachedDoneItems) : null;

    try {
      const requests = [listDeadlines({ status: "open" })];
      if (showCompleted) {
        requests.push(listDeadlines({ status: "done" }));
      }
      const [allOpen, groupedDone] = await Promise.all(requests);

      cachedGroupedOpen = allOpen;
      deadlinesCache.groupedOpen = allOpen;
      if (showCompleted) {
        cachedDoneItems = (groupedDone && groupedDone.done) || [];
        deadlinesCache.doneItems = cachedDoneItems;
      }

      const nextOpenJson = JSON.stringify(allOpen);
      const nextDoneJson = cachedDoneItems ? JSON.stringify(cachedDoneItems) : null;
      const changed =
        nextOpenJson !== prevOpenJson || (showCompleted && nextDoneJson !== prevDoneJson);

      if (!background || changed) {
        paintFromCache();
      }
      hasLoadedOnce = true;
    } catch (err) {
      if (background && hasLoadedOnce) {
        return;
      }
      hasLoadedOnce = false;
      if (err.status === 401) return;
      listSlot.textContent = "";
      listSlot.appendChild(
        el(
          "div",
          { className: "error-card", role: "alert", "aria-live": "assertive" },
          el("div", { className: "card-title-17" }, "Could not load deadlines"),
          el("p", { className: "card-body-muted-6" }, err.detail || "The server is unavailable right now."),
          el(
            "div",
            { className: "mt-14" },
            el("button", { type: "button", className: "btn-pill btn-teal", onClick: () => loadData() }, "Try again")
          )
        )
      );
    } finally {
      if (!background) {
        listSlot.classList.remove("is-updating");
      }
    }
  }

  container.appendChild(el("h1", { className: "page-title-xl" }, "Deadlines"));
  container.appendChild(bannerSlot);
  container.appendChild(filtersRow);
  container.appendChild(mobileControlsRow);
  container.appendChild(el("div", { className: "content-grid deadlines-grid" }, listSlot, railSlot));

  if (cachedGroupedOpen) {
    paintFromCache();
    loadData({ background: true });
  } else {
    renderFilters({ all: 0, student: 0, work: 0, subscription: 0, other: 0 });
    for (const skel of buildRailSkeleton()) {
      railSlot.appendChild(skel);
    }
    loadData({ background: false });
  }
  return { node: container, cleanup: clearCountdown };
}

function formatDateChipFromIso(dueAtIso) {
  const shifted = new Date(new Date(dueAtIso).getTime() + 330 * 60 * 1000);
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  return {
    day: String(shifted.getUTCDate()).padStart(2, "0"),
    month: months[shifted.getUTCMonth()],
  };
}
