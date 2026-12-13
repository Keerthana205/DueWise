import {
  clearToken,
  getMe,
  getToken,
  getUsage,
  setUnauthorizedHandler,
} from "./api.js";
import {
  clearAllDrafts,
  createEmptyDrafts,
  hasUnsavedContent,
} from "./drafts.js";
import {
  APP_TIMEZONE,
  createConcentricCircles,
  createLogo,
  createPlusCircle,
  createSettingsIcon,
  createSignOutIcon,
  el,
  getDisplayName,
  getInitials,
} from "./format.js";
import { renderAuthScreen } from "./screens/auth.js";
import { clearCachedSummary, renderDeadlinesScreen } from "./screens/deadlines.js";
import { renderAddTextScreen } from "./screens/addText.js";
import { renderReviewScreen } from "./screens/review.js";
import { renderSettingsScreen } from "./screens/settings.js";
import { renderLegalScreen } from "./screens/legal.js";

const root = document.getElementById("app");

const state = {
  user: null,
  usage: { used: 0, limit: 30 },
  counts: { open: 0, today: 0, overdue: 0 },
  reviewItems: [],
  deadlinesById: new Map(),
  banner: null,
  cleanup: null,
  shell: null,
  deadlinesCache: { groupedOpen: null, doneItems: null },
  drafts: createEmptyDrafts(),
};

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

const ROUTE_TITLES = {
  "#/signin": "Sign in - DueWise",
  "#/register": "Create account - DueWise",
  "#/deadlines": "Deadlines - DueWise",
  "#/add": "Add from text - DueWise",
  "#/review": "Review - DueWise",
  "#/manual": "Add manually - DueWise",
  "#/settings": "Account settings - DueWise",
  "#/legal": "Privacy Policy and Terms - DueWise",
};

function navigate(hash) {
  if (window.location.hash === hash) {
    renderRoute();
  } else {
    window.location.hash = hash;
  }
}

setUnauthorizedHandler(() => {
  state.user = null;
  state.counts = { open: 0, today: 0, overdue: 0 };
  state.reviewItems = [];
  state.deadlinesById.clear();
  state.shell = null;
  state.deadlinesCache = { groupedOpen: null, doneItems: null };
  clearCachedSummary();
  clearAllDrafts(state.drafts);
  closeActiveToast();
  navigate("#/signin");
});

async function refreshSessionAndUsage() {
  if (!getToken()) {
    state.user = null;
    return { status: "no_token" };
  }
  try {
    const [user, usage] = await Promise.all([getMe(), getUsage()]);
    state.user = user;
    state.usage = usage;
    return { status: "ok" };
  } catch (err) {
    if (err && err.status === 401) {
      return { status: "unauthorized" };
    }
    return {
      status: "error",
      detail:
        (err && err.detail) ||
        "The server isn't responding. Wait a few seconds and try again.",
    };
  }
}

function renderConnectionErrorScreen(detail) {
  return el(
    "main",
    { className: "main-col" },
    el(
      "div",
      { className: "error-card", role: "alert", "aria-live": "assertive" },
      el("div", { className: "card-title-17" }, "Could not reach the server"),
      el("p", { className: "card-body-muted-6" }, detail),
      el(
        "div",
        { className: "flex-row-gap-10 mt-14" },
        el(
          "button",
          {
            type: "button",
            className: "btn-pill btn-teal",
            onClick: () => renderRoute(),
          },
          "Try again"
        ),
        el(
          "button",
          {
            type: "button",
            className: "btn-pill btn-outline-line",
            onClick: () => {
              performSignOut();
              navigate("#/signin");
            },
          },
          "Sign out"
        )
      )
    )
  );
}

async function refreshUsage() {
  if (!getToken()) return state.usage;
  try {
    state.usage = await getUsage();
    const countEl = document.getElementById("sidebar-usage-count");
    const progEl = document.getElementById("sidebar-usage-progress");
    if (countEl) {
      countEl.textContent = `${state.usage.used} of ${state.usage.limit} used`;
    }
    if (progEl) {
      progEl.max = Math.max(1, state.usage.limit);
      progEl.value = Math.min(state.usage.used, Math.max(1, state.usage.limit));
    }
  } catch (_err) {
    // Ignore transient usage refresh errors
  }
  return state.usage;
}

function updateSidebarBadges({ open = 0, today = 0, overdue = 0 }) {
  state.counts = { open, today, overdue };
  const overdueEl = document.getElementById("nav-badge-overdue");
  const todayEl = document.getElementById("nav-badge-today");
  if (overdueEl) {
    overdueEl.textContent = String(overdue);
    overdueEl.hidden = overdue <= 0;
    overdueEl.setAttribute("aria-label", `${overdue} overdue`);
  }
  if (todayEl) {
    todayEl.textContent = String(today);
    todayEl.hidden = today <= 0;
    todayEl.setAttribute("aria-label", `${today} due today`);
  }
}

function setNavItemActive(link, isActive) {
  link.className = `nav-item${isActive ? " active" : ""}`;
  if (isActive) {
    link.setAttribute("aria-current", "page");
  } else {
    link.removeAttribute("aria-current");
  }
}

function performSignOut() {
  clearToken();
  state.user = null;
  state.counts = { open: 0, today: 0, overdue: 0 };
  state.reviewItems = [];
  state.deadlinesById.clear();
  state.shell = null;
  state.deadlinesCache = { groupedOpen: null, doneItems: null };
  clearCachedSummary();
  clearAllDrafts(state.drafts);
  closeActiveToast();
}

let activeToast = null;

function closeActiveToast({ immediate = false, runOnClose = true } = {}) {
  if (!activeToast) return;
  const current = activeToast;
  activeToast = null;
  if (current.timer) clearTimeout(current.timer);
  document.removeEventListener("keydown", current.onKeyDown);
  if (runOnClose && current.onClose) current.onClose();

  if (immediate || current.reduced) {
    if (current.card.parentNode) current.card.remove();
    return;
  }

  current.card.classList.add("is-leaving");
  setTimeout(() => {
    if (current.card.parentNode) current.card.remove();
  }, 200);
}

export function showToast(message, { actionLabel, onAction, duration, onClose } = {}) {
  closeActiveToast({ immediate: true });
  let region = document.getElementById("toast-region");
  if (!region) {
    region = el("div", {
      id: "toast-region",
      className: "toast-region",
      role: "status",
      "aria-live": "polite",
    });
    document.body.appendChild(region);
  }

  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hasAction = Boolean(actionLabel && typeof onAction === "function");
  const totalMs = typeof duration === "number" ? duration : hasAction ? 6000 : 4000;

  const cardClass = [
    "toast-card",
    hasAction ? "has-action" : "",
    reduced ? "" : "is-entering",
  ]
    .filter(Boolean)
    .join(" ");

  const card = el("div", { className: cardClass });
  card.appendChild(el("span", { className: "toast-msg" }, String(message || "")));

  const controls = el("div", { className: "toast-controls" });
  if (hasAction) {
    controls.appendChild(
      el(
        "button",
        {
          type: "button",
          className: "toast-action",
          onClick: () => {
            const fn = onAction;
            closeActiveToast({ immediate: true, runOnClose: false });
            fn();
          },
        },
        actionLabel
      )
    );
  }
  controls.appendChild(
    el(
      "button",
      {
        type: "button",
        className: "toast-close",
        "aria-label": "Close notification",
        onClick: () => closeActiveToast(),
      },
      "x"
    )
  );
  card.appendChild(controls);
  card.appendChild(el("div", { className: "toast-progress", "aria-hidden": "true" }));

  const toastState = {
    card,
    reduced,
    timer: null,
    remaining: totalMs,
    startedAt: 0,
    onClose,
    onKeyDown: (e) => {
      if (e.key === "Escape") {
        closeActiveToast();
      }
    },
  };

  function startTimer() {
    if (toastState.timer || toastState.remaining <= 0) return;
    toastState.startedAt = Date.now();
    toastState.timer = setTimeout(() => {
      closeActiveToast();
    }, toastState.remaining);
  }

  function pauseTimer() {
    if (!toastState.timer) return;
    clearTimeout(toastState.timer);
    toastState.timer = null;
    toastState.remaining = Math.max(0, toastState.remaining - (Date.now() - toastState.startedAt));
  }

  card.addEventListener("mouseenter", pauseTimer);
  card.addEventListener("mouseleave", startTimer);
  card.addEventListener("focusin", pauseTimer);
  card.addEventListener("focusout", startTimer);
  document.addEventListener("keydown", toastState.onKeyDown);

  region.appendChild(card);
  activeToast = toastState;

  if (!reduced) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        card.classList.remove("is-entering");
      });
    });
  }

  startTimer();
}

function buildMobileTop(route, email) {
  if (route === "#/add") {
    return el(
      "header",
      { className: "mobile-topbar" },
      el("a", { href: "#/deadlines", className: "mobile-back-link" }, "Deadlines"),
      createLogo("dark", 20)
    );
  }
  if (
    route === "#/review" ||
    route === "#/manual" ||
    route === "#/settings" ||
    route.startsWith("#/edit/")
  ) {
    const backTarget = route === "#/review" ? "#/add" : "#/deadlines";
    return el(
      "header",
      { className: "mobile-topbar" },
      el("a", { href: backTarget, className: "mobile-back-link" }, "Back"),
      createLogo("dark", 20)
    );
  }
  return el(
    "header",
    { className: "mobile-topbar" },
    createLogo("dark", 20),
    el(
      "a",
      {
        href: "#/settings",
        className: "initials-circle",
        "aria-label": "Settings",
      },
      getInitials(email)
    )
  );
}

function buildMobileBottom(route) {
  if (route !== "#/deadlines") return null;
  return el(
    "div",
    { className: "mobile-bottom-bar" },
    el(
      "a",
      { href: "#/add", className: "btn-pill btn-teal btn-block" },
      createPlusCircle("amber"),
      "Add from text"
    )
  );
}

function ensureAppShell() {
  if (state.shell && root.contains(state.shell.rootEl)) {
    return state.shell;
  }

  const email = state.user ? state.user.email : "";

  const overdueBadge = el(
    "span",
    {
      id: "nav-badge-overdue",
      className: "badge-circle badge-red tabular",
      hidden: state.counts.overdue <= 0,
      "aria-label": `${state.counts.overdue} overdue`,
    },
    String(state.counts.overdue)
  );
  const todayBadge = el(
    "span",
    {
      id: "nav-badge-today",
      className: "badge-circle badge-amber tabular",
      hidden: state.counts.today <= 0,
      "aria-label": `${state.counts.today} due today`,
    },
    String(state.counts.today)
  );

  const navDeadlines = el(
    "a",
    { href: "#/deadlines", className: "nav-item" },
    el("span", {}, "Deadlines"),
    el("span", { className: "nav-badges" }, overdueBadge, todayBadge)
  );
  const navAdd = el(
    "a",
    { href: "#/add", className: "nav-item" },
    el("span", {}, "Add from text")
  );
  const navManual = el(
    "a",
    { href: "#/manual", className: "nav-item" },
    el("span", {}, "Add manually")
  );

  const sidebar = el(
    "aside",
    { className: "sidebar" },
    createConcentricCircles("bl", 210),
    el("div", { className: "sidebar-brand" }, createLogo("dark", 22)),
    el(
      "nav",
      { className: "sidebar-nav", "aria-label": "Main" },
      navDeadlines,
      navAdd,
      navManual
    ),
    el(
      "div",
      { className: "sidebar-footer" },
      el(
        "div",
        { className: "sidebar-usage-box" },
        el("div", { className: "sidebar-usage-title" }, "AI requests today"),
        el(
          "div",
          { id: "sidebar-usage-count", className: "sidebar-usage-count tabular" },
          `${state.usage.used} of ${state.usage.limit} used`
        ),
        el("progress", {
          id: "sidebar-usage-progress",
          className: "sidebar-usage-progress",
          max: Math.max(1, state.usage.limit),
          value: Math.min(state.usage.used, Math.max(1, state.usage.limit)),
          "aria-label": "Daily AI requests used",
        })
      ),
      el(
        "div",
        { className: "user-btn", role: "group", "aria-label": "Account settings" },
        el("span", { className: "initials-circle", "aria-hidden": "true" }, getInitials(email)),
        el(
          "div",
          { className: "user-meta" },
          el("span", { className: "user-name" }, getDisplayName(email)),
          el(
            "div",
            { className: "user-sub-links" },
            el("a", { href: "#/settings" }, createSettingsIcon(), "Settings"),
            el(
              "button",
              {
                type: "button",
                className: "user-signout-link",
                onClick: () => {
                  performSignOut();
                  navigate("#/signin");
                },
              },
              createSignOutIcon(),
              "Sign out"
            )
          )
        )
      )
    )
  );

  const mobileTopEl = buildMobileTop("#/deadlines", email);
  const contentEl = el("main", { className: "main-col" });
  const rootEl = el("div", { className: "app-shell" }, sidebar, mobileTopEl, contentEl);

  root.textContent = "";
  root.appendChild(rootEl);

  state.shell = {
    rootEl,
    navDeadlines,
    navAdd,
    navManual,
    mobileTopEl,
    contentEl,
    mobileBottomEl: null,
  };
  return state.shell;
}

function mountShellRoute(route, screenNode) {
  const shell = ensureAppShell();
  const isDeadlines = route === "#/deadlines" || route.startsWith("#/edit/");
  const isAdd = route === "#/add" || route === "#/review";
  const isManual = route === "#/manual";
  const email = state.user ? state.user.email : "";

  setNavItemActive(shell.navDeadlines, isDeadlines);
  setNavItemActive(shell.navAdd, isAdd);
  setNavItemActive(shell.navManual, isManual);

  const nextMobileTop = buildMobileTop(route, email);
  shell.rootEl.replaceChild(nextMobileTop, shell.mobileTopEl);
  shell.mobileTopEl = nextMobileTop;

  shell.rootEl.replaceChild(screenNode, shell.contentEl);
  shell.contentEl = screenNode;

  const nextMobileBottom = buildMobileBottom(route);
  if (shell.mobileBottomEl && nextMobileBottom) {
    shell.rootEl.replaceChild(nextMobileBottom, shell.mobileBottomEl);
    shell.mobileBottomEl = nextMobileBottom;
  } else if (shell.mobileBottomEl) {
    shell.rootEl.removeChild(shell.mobileBottomEl);
    shell.mobileBottomEl = null;
  } else if (nextMobileBottom) {
    shell.rootEl.appendChild(nextMobileBottom);
    shell.mobileBottomEl = nextMobileBottom;
  }
}

async function renderRoute() {
  if (typeof state.cleanup === "function") {
    state.cleanup();
    state.cleanup = null;
  }

  const rawHash = window.location.hash || "#/deadlines";
  const route = rawHash.split("#")[1]
    ? `#/${rawHash.split("#")[1].replace(/^\/+/, "").split("#")[0]}`
    : "#/deadlines";

  const isEditRoute = /^#\/edit\/\d+$/.test(route);
  const normalizedRoute = ROUTE_TITLES[route] || isEditRoute ? route : "#/deadlines";

  document.title = isEditRoute
    ? "Edit deadline - DueWise"
    : ROUTE_TITLES[normalizedRoute] || "DueWise";

  if (normalizedRoute === "#/legal") {
    if (!state.user && getToken()) {
      await refreshSessionAndUsage();
    }
    state.shell = null;
    root.textContent = "";
    root.appendChild(renderLegalScreen({ user: state.user }));
    window.scrollTo(0, 0);
    return;
  }

  const hasToken = Boolean(getToken());
  if (!hasToken && normalizedRoute !== "#/signin" && normalizedRoute !== "#/register") {
    navigate("#/signin");
    return;
  }

  if (hasToken && (normalizedRoute === "#/signin" || normalizedRoute === "#/register")) {
    navigate("#/deadlines");
    return;
  }

  if (normalizedRoute === "#/signin" || normalizedRoute === "#/register") {
    state.shell = null;
    root.textContent = "";
    root.appendChild(
      renderAuthScreen(normalizedRoute === "#/register" ? "register" : "signin", {
        onSignedIn: refreshSessionAndUsage,
        navigate,
      })
    );
    window.scrollTo(0, 0);
    return;
  }

  if (!state.user) {
    const sessionRes = await refreshSessionAndUsage();
    if (sessionRes.status === "no_token" || sessionRes.status === "unauthorized") {
      clearToken();
      navigate("#/signin");
      return;
    }
    if (sessionRes.status === "error") {
      state.shell = null;
      root.textContent = "";
      root.appendChild(renderConnectionErrorScreen(sessionRes.detail));
      window.scrollTo(0, 0);
      return;
    }
  }

  let screenNode;
  if (normalizedRoute === "#/deadlines") {
    const result = renderDeadlinesScreen({
      navigate,
      refreshUsage,
      usage: state.usage,
      updateSidebarBadges,
      deadlinesCache: state.deadlinesCache,
      cacheDeadlines: (items) => {
        for (const item of items) {
          state.deadlinesById.set(item.id, item);
        }
      },
      consumeBanner: () => {
        const b = state.banner;
        state.banner = null;
        return b;
      },
    });
    screenNode = result.node;
    state.cleanup = result.cleanup;
  } else if (normalizedRoute === "#/add") {
    screenNode = renderAddTextScreen({
      draftText: state.drafts.addText,
      setDraftText: (val) => {
        state.drafts.addText = val;
      },
      setReviewItems: (items) => {
        state.reviewItems = items;
        state.drafts.reviewEdits = items.length ? items : null;
      },
      refreshUsage,
      usage: state.usage,
      navigate,
    });
  } else if (normalizedRoute === "#/review") {
    screenNode = renderReviewScreen("review", {
      reviewItems: state.reviewItems,
      setReviewItems: (items) => {
        state.reviewItems = items;
        state.drafts.reviewEdits = items.length ? items : null;
      },
      clearAddTextDraft: () => {
        state.drafts.addText = "";
      },
      setBanner: (text, isError = false) => {
        state.banner = { text, isError };
      },
      showToast,
      navigate,
    });
  } else if (normalizedRoute === "#/manual") {
    screenNode = renderReviewScreen("manual", {
      reviewItems: [],
      setReviewItems: (items) => {
        state.reviewItems = items;
      },
      manualDrafts: state.drafts.manual,
      setManualDrafts: (items) => {
        state.drafts.manual = items;
      },
      setBanner: (text, isError = false) => {
        state.banner = { text, isError };
      },
      showToast,
      navigate,
    });
  } else if (isEditRoute) {
    const editId = Number(normalizedRoute.split("/")[2]);
    screenNode = renderReviewScreen("edit", {
      editId,
      cachedDeadline: state.deadlinesById.get(editId) || null,
      setBanner: (text, isError = false) => {
        state.banner = { text, isError };
      },
      showToast,
      navigate,
    });
  } else if (normalizedRoute === "#/settings") {
    screenNode = renderSettingsScreen({
      user: state.user,
      usage: state.usage,
      onSignedOut: performSignOut,
      navigate,
    });
  }

  mountShellRoute(normalizedRoute, screenNode);
  window.scrollTo(0, 0);
}

window.addEventListener("beforeunload", (e) => {
  if (hasUnsavedContent(state.drafts, state.reviewItems, todayIsoKolkata())) {
    e.preventDefault();
    e.returnValue = "";
  }
});

window.addEventListener("hashchange", renderRoute);
renderRoute();
