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
  state.reviewItems = [];
  state.deadlinesById.clear();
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

function buildAppShell(route, contentNode) {
  const isDeadlines =
    route === "#/deadlines" || route.startsWith("#/edit/");
  const isAdd = route === "#/add" || route === "#/review";
  const isManual = route === "#/manual";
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

  const sidebar = el(
    "aside",
    { className: "sidebar" },
    createConcentricCircles("bl", 210),
    el("div", { className: "sidebar-brand" }, createLogo("dark", 22)),
    el(
      "nav",
      { className: "sidebar-nav", "aria-label": "Main" },
      el(
        "a",
        { href: "#/deadlines", className: `nav-item${isDeadlines ? " active" : ""}` },
        el("span", {}, "Deadlines"),
        el("span", { className: "nav-badges" }, overdueBadge, todayBadge)
      ),
      el(
        "a",
        { href: "#/add", className: `nav-item${isAdd ? " active" : ""}` },
        el("span", {}, "Add from text")
      ),
      el(
        "a",
        { href: "#/manual", className: `nav-item${isManual ? " active" : ""}` },
        el("span", {}, "Add manually")
      )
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

  let mobileTop;
  if (route === "#/add") {
    mobileTop = el(
      "header",
      { className: "mobile-topbar" },
      el("a", { href: "#/deadlines", className: "mobile-back-link" }, "Deadlines"),
      createLogo("dark", 20)
    );
  } else if (route === "#/review" || route === "#/manual" || route.startsWith("#/edit/")) {
    const backTarget = route === "#/review" ? "#/add" : "#/deadlines";
    mobileTop = el(
      "header",
      { className: "mobile-topbar" },
      el("a", { href: backTarget, className: "mobile-back-link" }, "Back"),
      createLogo("dark", 20)
    );
  } else {
    mobileTop = el(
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

  const mobileBottom =
    route === "#/deadlines"
      ? el(
          "div",
          { className: "mobile-bottom-bar" },
          el(
            "a",
            { href: "#/add", className: "btn-pill btn-teal btn-block" },
            createPlusCircle("amber"),
            "Add from text"
          )
        )
      : null;

  return el("div", { className: "app-shell" }, sidebar, mobileTop, contentNode, mobileBottom);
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
    root.textContent = "";
    root.appendChild(renderLegalScreen({ user: state.user }));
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
    root.textContent = "";
    root.appendChild(
      renderAuthScreen(normalizedRoute === "#/register" ? "register" : "signin", {
        onSignedIn: refreshSessionAndUsage,
        navigate,
      })
    );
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
        state.reviewItems = [];
        state.deadlinesById.clear();
      },
      navigate,
    });
  }

  root.textContent = "";
  root.appendChild(buildAppShell(normalizedRoute, screenNode));
}

window.addEventListener("hashchange", renderRoute);
renderRoute();
