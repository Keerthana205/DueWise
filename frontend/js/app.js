import {
  clearToken,
  getMe,
  getToken,
  getUsage,
  setUnauthorizedHandler,
} from "./api.js";
import {
  createConcentricCircles,
  createLogo,
  createPlusCircle,
  el,
  getDisplayName,
  getInitials,
} from "./format.js";
import { renderAuthScreen } from "./screens/auth.js";
import { renderDeadlinesScreen } from "./screens/deadlines.js";
import { renderAddTextScreen } from "./screens/addText.js";
import { renderReviewScreen } from "./screens/review.js";
import { renderSettingsScreen } from "./screens/settings.js";
import { renderLegalScreen } from "./screens/legal.js";

const root = document.getElementById("app");

const state = {
  user: null,
  usage: { used: 0, limit: 30 },
  counts: { today: 0, overdue: 0 },
  reviewItems: [],
  deadlinesById: new Map(),
  banner: null,
  cleanup: null,
  shell: null,
  deadlinesCache: { groupedOpen: null, doneItems: null },
};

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
  state.counts = { today: 0, overdue: 0 };
  state.reviewItems = [];
  state.deadlinesById.clear();
  state.shell = null;
  state.deadlinesCache = { groupedOpen: null, doneItems: null };
  navigate("#/signin");
});

async function refreshSessionAndUsage() {
  if (!getToken()) {
    state.user = null;
    return false;
  }
  try {
    const [user, usage] = await Promise.all([getMe(), getUsage()]);
    state.user = user;
    state.usage = usage;
    return true;
  } catch (_err) {
    return false;
  }
}

async function refreshUsage() {
  if (!getToken()) return;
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
}

function updateSidebarBadges({ today = 0, overdue = 0 }) {
  state.counts = { today, overdue };
  const overdueEl = document.getElementById("nav-badge-overdue");
  const todayEl = document.getElementById("nav-badge-today");
  if (overdueEl) {
    overdueEl.textContent = String(overdue);
    overdueEl.hidden = overdue <= 0;
  }
  if (todayEl) {
    todayEl.textContent = String(today);
    todayEl.hidden = today <= 0;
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

function buildMobileTop(route, email) {
  if (route === "#/add") {
    return el(
      "header",
      { className: "mobile-topbar" },
      el("a", { href: "#/deadlines", className: "mobile-back-link" }, "Deadlines"),
      createLogo("dark", 20)
    );
  }
  if (route === "#/review" || route === "#/manual" || route.startsWith("#/edit/")) {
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
        "aria-label": email ? `Account settings for ${email}` : "Account settings",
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
    },
    String(state.counts.overdue)
  );
  const todayBadge = el(
    "span",
    {
      id: "nav-badge-today",
      className: "badge-circle badge-amber tabular",
      hidden: state.counts.today <= 0,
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
        { className: "user-btn" },
        el(
          "a",
          {
            href: "#/settings",
            className: "initials-circle",
            "aria-label": email ? `Account settings for ${email}` : "Account settings",
          },
          getInitials(email)
        ),
        el(
          "div",
          { className: "user-meta" },
          el("a", { href: "#/settings", className: "user-name" }, getDisplayName(email)),
          el(
            "div",
            { className: "user-sub-links" },
            el("a", { href: "#/legal#privacy" }, "Privacy"),
            " · ",
            el("a", { href: "#/legal#terms" }, "Terms")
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
    const ok = await refreshSessionAndUsage();
    if (!ok) {
      navigate("#/signin");
      return;
    }
  }

  let screenNode;
  if (normalizedRoute === "#/deadlines") {
    const result = renderDeadlinesScreen({
      navigate,
      refreshUsage,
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
      setReviewItems: (items) => {
        state.reviewItems = items;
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
      },
      setBanner: (text, isError = false) => {
        state.banner = { text, isError };
      },
      navigate,
    });
  } else if (normalizedRoute === "#/manual") {
    screenNode = renderReviewScreen("manual", {
      reviewItems: [],
      setReviewItems: (items) => {
        state.reviewItems = items;
      },
      setBanner: (text, isError = false) => {
        state.banner = { text, isError };
      },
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
      navigate,
    });
  } else if (normalizedRoute === "#/settings") {
    screenNode = renderSettingsScreen({
      user: state.user,
      usage: state.usage,
      onSignedOut: () => {
        clearToken();
        state.user = null;
        state.counts = { today: 0, overdue: 0 };
        state.reviewItems = [];
        state.deadlinesById.clear();
        state.shell = null;
        state.deadlinesCache = { groupedOpen: null, doneItems: null };
      },
      navigate,
    });
  }

  mountShellRoute(normalizedRoute, screenNode);
  window.scrollTo(0, 0);
}

window.addEventListener("hashchange", renderRoute);
renderRoute();
