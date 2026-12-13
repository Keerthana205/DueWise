export const APP_TIMEZONE = "Asia/Kolkata";

const IST_OFFSET_MS = 330 * 60 * 1000;
const SVG_NS = "http://www.w3.org/2000/svg";

function toIstParts(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const shifted = new Date(d.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    epochDay: Math.floor(
      Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) / 86400000
    ),
  };
}

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function formatTime12h(hour, minute) {
  const period = hour >= 12 ? "pm" : "am";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const mm = String(minute).padStart(2, "0");
  return `${h12}:${mm} ${period}`;
}

export function formatDisplayDateTime(dueAtIso, allDay, nowDate = new Date()) {
  const due = toIstParts(dueAtIso);
  const now = toIstParts(nowDate);
  const isToday = due.epochDay === now.epochDay;

  let datePart;
  if (isToday) {
    datePart = "Today";
  } else {
    const base = `${SHORT_DAYS[due.weekday]} ${due.day} ${SHORT_MONTHS[due.month]}`;
    datePart = due.year !== now.year ? `${base} ${due.year}` : base;
  }

  if (allDay) {
    return datePart;
  }
  return `${datePart}, ${formatTime12h(due.hour, due.minute)}`;
}

export function formatRowDueTime(dueAtIso, allDay, nowDate = new Date()) {
  const due = toIstParts(dueAtIso);
  const now = toIstParts(nowDate);
  if (due.year !== now.year) {
    const fullDate = `${SHORT_DAYS[due.weekday]} ${due.day} ${SHORT_MONTHS[due.month]} ${due.year}`;
    return allDay ? fullDate : `${fullDate}, ${formatTime12h(due.hour, due.minute)}`;
  }
  if (allDay) {
    return SHORT_DAYS[due.weekday];
  }
  if (due.epochDay === now.epochDay) {
    return formatTime12h(due.hour, due.minute);
  }
  return `${SHORT_DAYS[due.weekday]}, ${formatTime12h(due.hour, due.minute)}`;
}

export function formatDateChip(dueAtIso) {
  const due = toIstParts(dueAtIso);
  return {
    day: String(due.day).padStart(2, "0"),
    month: SHORT_MONTHS[due.month].toUpperCase(),
  };
}

export function formatRelativeTime(dueAtIso, allDay, { mobile = false, nowDate = new Date() } = {}) {
  const dueMs = new Date(dueAtIso).getTime();
  const nowMs = nowDate.getTime();
  const due = toIstParts(dueAtIso);
  const now = toIstParts(nowDate);
  const dayDiff = due.epochDay - now.epochDay;

  if (dueMs < nowMs) {
    if (dayDiff === 0) {
      const diffMin = Math.max(1, Math.floor((nowMs - dueMs) / 60000));
      if (diffMin < 60) {
        return mobile ? `${diffMin} min late` : `${diffMin} min overdue`;
      }
      const hoursOver = Math.floor(diffMin / 60);
      return mobile ? `${hoursOver} h late` : `${hoursOver} h overdue`;
    }
    const daysOver = Math.abs(dayDiff);
    if (mobile) {
      return daysOver === 1 ? "1 day late" : `${daysOver} days late`;
    }
    return daysOver === 1 ? "1 day overdue" : `${daysOver} days overdue`;
  }

  if (dayDiff === 0) {
    if (allDay) {
      return "today";
    }
    const totalMin = Math.max(1, Math.floor((dueMs - nowMs) / 60000));
    if (totalMin < 60) {
      return mobile ? `in ${totalMin} m` : `in ${totalMin} min`;
    }
    const hours = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    if (mins > 0) {
      return mobile ? `in ${hours} h ${mins} m` : `in ${hours} h ${mins} min`;
    }
    return `in ${hours} h`;
  }

  if (dayDiff === 1) {
    return mobile ? "tomorrow" : "in 1 day";
  }
  return `in ${dayDiff} days`;
}

export function formatRelativeLabel(dueAtIso, allDay, nowDate = new Date()) {
  return formatRelativeTime(dueAtIso, allDay, { mobile: false, nowDate });
}

export function formatMobileRelativeLabel(dueAtIso, allDay, nowDate = new Date()) {
  return formatRelativeTime(dueAtIso, allDay, { mobile: true, nowDate });
}

export function formatCountdown(dueAtIso, nowDate = new Date()) {
  const diffSec = Math.max(0, Math.floor((new Date(dueAtIso).getTime() - nowDate.getTime()) / 1000));
  const hours = Math.floor(diffSec / 3600);
  if (hours > 99) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return `${days}d ${remHours}h`;
  }
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatNextDueStatus(item, nowDate = new Date()) {
  if (item.all_day) {
    const due = toIstParts(item.due_at);
    const now = toIstParts(nowDate);
    const dayDiff = due.epochDay - now.epochDay;
    if (dayDiff <= 0) return "Due today";
    if (dayDiff === 1) return "Tomorrow";
    return `in ${dayDiff} days`;
  }
  return formatCountdown(item.due_at, nowDate);
}

export function formatSaveCountLabel(count) {
  return `${count === 1 ? "deadline" : "deadlines"} to save`;
}

export function formatSaveButtonLabel(count) {
  return `Save ${count} ${count === 1 ? "deadline" : "deadlines"}`;
}

export function formatSaveBannerText(sentCount, createdCount) {
  if (createdCount === 0) {
    return `Nothing new to save. All ${sentCount} already existed.`;
  }
  const noun = createdCount === 1 ? "deadline" : "deadlines";
  if (createdCount === sentCount) {
    return `Saved ${createdCount} ${noun}.`;
  }
  const skipped = sentCount - createdCount;
  const verb = skipped === 1 ? "was" : "were";
  return `Saved ${createdCount} ${noun}. ${skipped} already existed and ${verb} skipped.`;
}

export function formatLongTodayKolkata(nowDate = new Date()) {
  const p = toIstParts(nowDate);
  return `${LONG_DAYS[p.weekday]} ${p.day} ${LONG_MONTHS[p.month]} ${p.year}`;
}

export function formatShortTodayKolkata(nowDate = new Date()) {
  const p = toIstParts(nowDate);
  return `${SHORT_DAYS[p.weekday]} ${p.day} ${SHORT_MONTHS[p.month]} ${p.year}`;
}

export function formatShortDateOnly(isoDate, nowDate = new Date()) {
  if (!isoDate) return "";
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const now = toIstParts(nowDate);
  const base = `${SHORT_DAYS[dt.getUTCDay()]} ${d} ${SHORT_MONTHS[m - 1]}`;
  return y !== now.year ? `${base} ${y}` : base;
}

export function toKolkataDateInput(dueAtIso) {
  const p = toIstParts(dueAtIso);
  return `${p.year}-${String(p.month + 1).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function toKolkataTimeInput(dueAtIso, allDay) {
  if (allDay) return "";
  const p = toIstParts(dueAtIso);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

export function isDueWiseDailyLimitError(err) {
  if (!err || err.status !== 429) return false;
  const detail = String(err.detail || "").toLowerCase();
  return (
    detail.includes("daily extraction limit") ||
    detail.includes("daily ai capacity")
  );
}

export function getInitials(email) {
  if (!email) return "D";
  const local = (email.split("@")[0] || "").trim();
  return local ? local[0].toUpperCase() : "D";
}

export function getDisplayName(email) {
  if (!email) return "User";
  return email.split("@")[0] || email;
}

export function formatCategoryLabel(category) {
  if (!category) return "Other";
  return category.charAt(0).toUpperCase() + category.slice(1);
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val === null || val === undefined || val === false) continue;
    if (key === "className") {
      node.className = val;
    } else if (key.startsWith("on") && typeof val === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (key === "value" && "value" in node) {
      node.value = val;
    } else if (key === "checked" && "checked" in node) {
      node.checked = Boolean(val);
    } else {
      node.setAttribute(key, String(val));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

export function createLogo(variant = "dark", size = 22) {
  const strokeColor = variant === "dark" ? "#F3F5F2" : "#1E3A32";
  const svg = svgEl("svg", {
    width: size,
    height: size,
    viewBox: "0 0 22 22",
    "aria-hidden": "true",
  });
  svg.appendChild(
    svgEl("circle", {
      cx: 11,
      cy: 11,
      r: 9.5,
      fill: "none",
      stroke: strokeColor,
      "stroke-width": 2,
    })
  );
  svg.appendChild(
    svgEl("path", {
      d: "M11 11 V1.5 A9.5 9.5 0 0 1 20.5 11 Z",
      fill: "#B7D98B",
    })
  );
  return el(
    "div",
    { className: `dw-logo ${variant === "dark" ? "dw-logo-dark" : "dw-logo-light"}` },
    svg,
    el("span", { className: "dw-logo-text" }, "DueWise")
  );
}

export function createConcentricCircles(position = "bl", size = 200) {
  const svg = svgEl("svg", {
    class: `deco-circles deco-circles-${position}`,
    width: size,
    height: size,
    viewBox: "0 0 200 200",
    "aria-hidden": "true",
  });
  const cx = position.includes("r") ? 150 : 50;
  const cy = position.includes("t") ? 50 : 150;
  for (const r of [42, 74, 106, 138]) {
    svg.appendChild(
      svgEl("circle", {
        cx,
        cy,
        r,
        fill: "none",
        stroke: "#F3F5F2",
        "stroke-opacity": "0.12",
        "stroke-width": "1",
      })
    );
  }
  return svg;
}

export function createRingStat({ value, total, label, color, redValue = false }) {
  const r = 17;
  const circ = 2 * Math.PI * r;
  const ratio = total > 0 ? Math.min(1, Math.max(0, value / total)) : 0;
  const dash = ratio * circ;

  const svg = svgEl("svg", {
    width: 42,
    height: 42,
    viewBox: "0 0 42 42",
    "aria-hidden": "true",
  });
  svg.appendChild(
    svgEl("circle", {
      cx: 21,
      cy: 21,
      r,
      fill: "none",
      stroke: "#D3D9D5",
      "stroke-width": 3.5,
    })
  );
  if (dash > 0) {
    svg.appendChild(
      svgEl("circle", {
        cx: 21,
        cy: 21,
        r,
        fill: "none",
        stroke: color,
        "stroke-width": 3.5,
        "stroke-dasharray": `${dash.toFixed(2)} ${circ.toFixed(2)}`,
        "stroke-linecap": "round",
        transform: "rotate(-90 21 21)",
      })
    );
  }

  return el(
    "div",
    { className: "ring-stat" },
    el(
      "div",
      { className: "ring-wrap" },
      svg,
      el("span", { className: `ring-num tabular${redValue ? " ring-num-red" : ""}` }, String(value))
    ),
    el("span", { className: "ring-label" }, label)
  );
}

export function createCombinedStatsRing({ openCount, overdueCount, todayCount }) {
  const size = 116;
  const center = size / 2;
  const r = 46;
  const strokeWidth = 9;
  const circ = 2 * Math.PI * r;
  const upcomingCount = Math.max(0, openCount - overdueCount - todayCount);

  const svg = svgEl("svg", {
    width: size,
    height: size,
    viewBox: `0 0 ${size} ${size}`,
    "aria-hidden": "true",
  });

  if (openCount <= 0) {
    svg.appendChild(
      svgEl("circle", {
        cx: center,
        cy: center,
        r,
        fill: "none",
        stroke: "#D3D9D5",
        "stroke-width": strokeWidth,
      })
    );
  } else {
    const segments = [
      { count: overdueCount, color: "#A63A2B" },
      { count: todayCount, color: "#B7D98B" },
      { count: upcomingCount, color: "#1E3A32" },
    ].filter((seg) => seg.count > 0);
    const gap = segments.length > 1 ? 3 : 0;
    let offset = 0;
    for (const seg of segments) {
      const rawLen = (seg.count / openCount) * circ;
      const drawLen = Math.max(1, rawLen - gap);
      svg.appendChild(
        svgEl("circle", {
          cx: center,
          cy: center,
          r,
          fill: "none",
          stroke: seg.color,
          "stroke-width": strokeWidth,
          "stroke-dasharray": `${drawLen.toFixed(2)} ${circ.toFixed(2)}`,
          "stroke-dashoffset": (-offset - gap / 2).toFixed(2),
          transform: `rotate(-90 ${center} ${center})`,
        })
      );
      offset += rawLen;
    }
  }

  return el(
    "div",
    { className: "combined-ring-stat" },
    el(
      "div",
      {
        className: "combined-ring-wrap",
        role: "img",
        "aria-label": `${openCount} open: ${overdueCount} overdue, ${todayCount} due today, ${upcomingCount} later`,
      },
      svg,
      el("span", { className: "combined-ring-num tabular", "aria-hidden": "true" }, String(openCount))
    ),
    el(
      "div",
      { className: "combined-ring-legend" },
      el(
        "span",
        { className: "legend-item" },
        el("span", { className: "legend-dot legend-dot-red" }),
        el("span", { className: `legend-count tabular${overdueCount > 0 ? " legend-count-red" : ""}` }, String(overdueCount)),
        el("span", { className: "legend-text" }, "Overdue")
      ),
      el(
        "span",
        { className: "legend-item" },
        el("span", { className: "legend-dot legend-dot-amber" }),
        el("span", { className: "legend-count tabular" }, String(todayCount)),
        el("span", { className: "legend-text" }, "Today")
      ),
      el(
        "span",
        { className: "legend-item" },
        el("span", { className: "legend-dot legend-dot-teal" }),
        el("span", { className: "legend-count tabular" }, String(upcomingCount)),
        el("span", { className: "legend-text" }, "Later")
      )
    )
  );
}

export function createPlusCircle(theme = "amber") {
  const svg = svgEl("svg", {
    width: 12,
    height: 12,
    viewBox: "0 0 12 12",
    "aria-hidden": "true",
  });
  svg.appendChild(
    svgEl("path", {
      d: "M6 1.5 V10.5 M1.5 6 H10.5",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
    })
  );
  return el(
    "span",
    { className: `btn-plus-circle ${theme === "teal" ? "btn-plus-teal" : "btn-plus-amber"}` },
    svg
  );
}

export function createDownloadIcon() {
  const svg = svgEl("svg", {
    width: 16,
    height: 16,
    viewBox: "0 0 16 16",
    "aria-hidden": "true",
  });
  svg.appendChild(
    svgEl("path", {
      d: "M8 2.5 V10.5 M4.8 7.5 L8 10.8 L11.2 7.5 M3 13.2 H13",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.6",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })
  );
  return svg;
}

export function createCheckIcon() {
  const svg = svgEl("svg", {
    width: 12,
    height: 12,
    viewBox: "0 0 12 12",
    "aria-hidden": "true",
  });
  svg.appendChild(
    svgEl("path", {
      d: "M2.5 6.2 L4.9 8.6 L9.5 3.6",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.8",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })
  );
  return svg;
}

export function createBackArrowIcon() {
  const svg = svgEl("svg", {
    width: 14,
    height: 14,
    viewBox: "0 0 16 16",
    "aria-hidden": "true",
  });
  svg.appendChild(
    svgEl("path", {
      d: "M13 8 H3.5 M7.2 4.2 L3.2 8 L7.2 11.8",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.8",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })
  );
  return svg;
}

export function createRefreshIcon() {
  const svg = svgEl("svg", {
    width: 13,
    height: 13,
    viewBox: "0 0 16 16",
    "aria-hidden": "true",
  });
  svg.appendChild(
    svgEl("path", {
      d: "M13.5 8 A5.5 5.5 0 1 1 11.9 4.1 M13.5 2.5 V5.5 H10.5",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.7",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })
  );
  return svg;
}

export function createDueTodayCircleIcon() {
  const svg = svgEl("svg", {
    width: 28,
    height: 28,
    viewBox: "0 0 28 28",
    "aria-hidden": "true",
  });
  svg.appendChild(
    svgEl("circle", {
      cx: 14,
      cy: 14,
      r: 12.25,
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.5",
    })
  );
  svg.appendChild(
    svgEl("path", {
      d: "M14 9.5 V14 L17 15.8",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.6",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })
  );
  return svg;
}

export function createOverdueCircleIcon() {
  const svg = svgEl("svg", {
    width: 28,
    height: 28,
    viewBox: "0 0 28 28",
    "aria-hidden": "true",
  });
  svg.appendChild(
    svgEl("circle", {
      cx: 14,
      cy: 14,
      r: 12.25,
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.5",
    })
  );
  svg.appendChild(
    svgEl("path", {
      d: "M14 8.5 V15",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.8",
      "stroke-linecap": "round",
    })
  );
  svg.appendChild(
    svgEl("circle", {
      cx: 14,
      cy: 18.4,
      r: 1.05,
      fill: "currentColor",
    })
  );
  return svg;
}

export function createSettingsIcon() {
  const svg = svgEl("svg", {
    width: 13,
    height: 13,
    viewBox: "0 0 24 24",
    "aria-hidden": "true",
  });
  svg.appendChild(
    svgEl("circle", {
      cx: 12,
      cy: 12,
      r: 3,
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
    })
  );
  svg.appendChild(
    svgEl("path", {
      d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })
  );
  return svg;
}

export function createSignOutIcon() {
  const svg = svgEl("svg", {
    width: 13,
    height: 13,
    viewBox: "0 0 16 16",
    "aria-hidden": "true",
  });
  svg.appendChild(
    svgEl("path", {
      d: "M6.5 2.5 H3.5 A1 1 0 0 0 2.5 3.5 V12.5 A1 1 0 0 0 3.5 13.5 H6.5 M10.5 5 L13.5 8 L10.5 11 M5.5 8 H13.2",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })
  );
  return svg;
}
