export const APP_TIMEZONE = "Asia/Kolkata";

const IST_OFFSET_MS = 330 * 60 * 1000;

function toIstParts(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const shifted = new Date(d.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(), // 0-11
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(), // 0=Sun..6=Sat
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    epochDay: Math.floor(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) / 86400000),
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

export function formatRelativeLabel(dueAtIso, allDay, nowDate = new Date()) {
  const dueMs = new Date(dueAtIso).getTime();
  const nowMs = nowDate.getTime();
  const due = toIstParts(dueAtIso);
  const now = toIstParts(nowDate);
  const dayDiff = due.epochDay - now.epochDay;

  if (dueMs < nowMs) {
    if (dayDiff === 0) {
      const hoursOver = Math.max(1, Math.floor((nowMs - dueMs) / 3600000));
      return hoursOver === 1 ? "1 hour overdue" : `${hoursOver} hours overdue`;
    }
    const daysOver = Math.abs(dayDiff);
    return daysOver === 1 ? "1 day overdue" : `${daysOver} days overdue`;
  }

  if (dayDiff === 0) {
    if (allDay) {
      return "due today";
    }
    const hoursLeft = Math.floor((dueMs - nowMs) / 3600000);
    if (hoursLeft >= 1) {
      return hoursLeft === 1 ? "in 1 hour" : `in ${hoursLeft} hours`;
    }
    return "due soon";
  }

  return dayDiff === 1 ? "in 1 day" : `in ${dayDiff} days`;
}

export function formatLongTodayKolkata(nowDate = new Date()) {
  const p = toIstParts(nowDate);
  return `${LONG_DAYS[p.weekday]} ${p.day} ${LONG_MONTHS[p.month]} ${p.year}`;
}

export function formatShortTodayKolkata(nowDate = new Date()) {
  const p = toIstParts(nowDate);
  return `${SHORT_DAYS[p.weekday]} ${p.day} ${SHORT_MONTHS[p.month]} ${p.year}`;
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

export function getInitials(email) {
  if (!email) return "DW";
  const local = email.split("@")[0] || "";
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return local.slice(0, 2).toUpperCase() || "DW";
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
    } else if (key === "value" && ("value" in node)) {
      node.value = val;
    } else if (key === "checked" && ("checked" in node)) {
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
