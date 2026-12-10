import {
  clearToken,
  exportIcsFile,
  getMe,
  getToken,
  getUsage,
  setUnauthorizedHandler,
} from "./api.js";
import { el, getInitials } from "./format.js";
import { createWordmark, renderAuthScreen } from "./screens/auth.js";
import { renderDeadlinesScreen } from "./screens/deadlines.js";
import { renderAddTextScreen } from "./screens/addText.js";
import { renderReviewScreen } from "./screens/review.js";
import { renderSettingsScreen } from "./screens/settings.js";
import { renderLegalScreen } from "./screens/legal.js";

const root = document.getElementById("app");

const state = {
  user: null,
  usage: { used: 0, limit: 30 },
  reviewItems: [],
};

const ROUTE_TITLES = {
  "#/signin": "Sign in - DueWise",
  "#/register": "Create account - DueWise",
  "#/deadlines": "Deadlines - DueWise",
  "#/add": "Add from text - DueWise",
  "#/review": "Review deadlines - DueWise",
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
    const barEl = document.getElementById("sidebar-usage-bar");
    if (countEl) {
      countEl.textContent = `${state.usage.used} of ${state.usage.limit} used`;
    }
    if (barEl) {
      const pct = Math.min(100, Math.round((state.usage.used / Math.max(1, state.usage.limit)) * 100));
      barEl.style.width = `${pct}%`;
    }
  } catch (_err) {
    // Ignore transient usage refresh errors
  }
}

function buildAppShell(route, contentNode) {
  const pct = Math.min(100, Math.round((state.usage.used / Math.max(1, state.usage.limit)) * 100));

  const sidebar = el(
    "aside",
    { className: "sidebar" },
    el("div", { className: "sidebar-brand" }, createWordmark(22)),
    el(
      "nav",
      { className: "sidebar-nav", "aria-label": "Main" },
      el("a", { href: "#/deadlines", className: `nav-item${route === "#/deadlines" ? " active" : ""}` }, "Deadlines"),
      el("a", { href: "#/add", className: `nav-item${route === "#/add" || route === "#/review" ? " active" : ""}` }, "Add from text"),
      el(
        "button",
        {
          type: "button",
          className: "nav-item",
          onClick: async () => {
            try {
              await exportIcsFile();
            } catch (_err) {
              // Handled in api.js
            }
          },
        },
        "Calendar export"
      ),
      el("a", { href: "#/legal", className: `nav-item${route === "#/legal" ? " active" : ""}` }, "Privacy and terms"),
      el("a", { href: "#/settings", className: `nav-item${route === "#/settings" ? " active" : ""}` }, "Settings")
    ),
    el(
      "div",
      { className: "sidebar-footer" },
      el(
        "div",
        { className: "usage-box" },
        el("div", { className: "usage-title" }, "AI extractions today"),
        el("div", { id: "sidebar-usage-count", className: "usage-count tabular" }, `${state.usage.used} of ${state.usage.limit} used`),
        el("div", { className: "usage-bar-track" }, el("div", { id: "sidebar-usage-bar", className: "usage-bar-fill", style: `width:${pct}%` })),
        el("div", { className: "usage-note" }, "Resets at midnight. Manual entry always works.")
      ),
      el(
        "div",
        { className: "user-chip" },
        el("span", { className: "user-email" }, state.user ? state.user.email : ""),
        el(
          "div",
          { className: "user-actions" },
          el(
            "button",
            {
              type: "button",
              className: "btn-link",
              onClick: () => {
                clearToken();
                state.user = null;
                navigate("#/signin");
              },
            },
            "Sign out"
          )
        )
      )
    )
  );

  const mobileTop = el(
    "header",
    { className: "mobile-topbar" },
    route === "#/add"
      ? el("a", { href: "#/deadlines", className: "btn-link" }, "Deadlines")
      : route === "#/review"
        ? el("a", { href: "#/add", className: "btn-link" }, "Back to text")
        : createWordmark(20),
    route === "#/add" || route === "#/review"
      ? createWordmark(20)
      : el(
          "a",
          {
            href: "#/settings",
            className: "mobile-initials",
            "aria-label": state.user ? `Account settings for ${state.user.email}` : "Account settings",
          },
          getInitials(state.user ? state.user.email : "")
        )
  );

  const mobileBottom =
    route === "#/deadlines"
      ? el(
          "div",
          { className: "mobile-bottom-bar" },
          el("a", { href: "#/add", className: "btn-primary btn-block" }, "Add from text")
        )
      : null;

  return el("div", { className: "app-shell" }, sidebar, mobileTop, contentNode, mobileBottom);
}

async function renderRoute() {
  const rawHash = window.location.hash || "#/deadlines";
  const route = rawHash.split("#")[1] ? `#/${rawHash.split("#")[1].replace(/^\/+/, "").split("#")[0]}` : "#/deadlines";
  const normalizedRoute = ROUTE_TITLES[route] ? route : "#/deadlines";

  document.title = ROUTE_TITLES[normalizedRoute] || "DueWise";

  if (normalizedRoute === "#/legal") {
    root.textContent = "";
    root.appendChild(renderLegalScreen());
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
    screenNode = renderDeadlinesScreen({ navigate, refreshUsage });
  } else if (normalizedRoute === "#/add") {
    screenNode = renderAddTextScreen({
      setReviewItems: (items) => {
        state.reviewItems = items;
      },
      refreshUsage,
      navigate,
    });
  } else if (normalizedRoute === "#/review") {
    screenNode = renderReviewScreen("review", {
      reviewItems: state.reviewItems,
      setReviewItems: (items) => {
        state.reviewItems = items;
      },
      navigate,
    });
  } else if (normalizedRoute === "#/manual") {
    screenNode = renderReviewScreen("manual", {
      reviewItems: [],
      setReviewItems: (items) => {
        state.reviewItems = items;
      },
      navigate,
    });
  } else if (normalizedRoute === "#/settings") {
    screenNode = renderSettingsScreen({
      user: state.user,
      onSignedOut: () => {
        state.user = null;
        state.reviewItems = [];
      },
      navigate,
    });
  }

  root.textContent = "";
  root.appendChild(buildAppShell(normalizedRoute, screenNode));
}

window.addEventListener("hashchange", renderRoute);
renderRoute();
