import { getToken } from "../api.js";
import { createBackArrowIcon, createLogo, el, getInitials } from "../format.js";

export function renderLegalScreen({ user } = {}) {
  const signedIn = Boolean(getToken());
  const backHref = signedIn ? "#/deadlines" : "#/signin";
  const backLabel = signedIn ? "Back to deadlines" : "Back to sign in";

  const topbar = el(
    "header",
    { className: "legal-topbar" },
    createLogo("dark", 22),
    el(
      "div",
      { className: "legal-topbar-right" },
      signedIn && user
        ? el(
            "a",
            {
              href: "#/settings",
              className: "initials-circle initials-on-dark",
              "aria-label": `Account settings for ${user.email}`,
            },
            getInitials(user.email)
          )
        : null
    )
  );

  return el(
    "div",
    {},
    topbar,
    el(
      "div",
      { className: "legal-wrap" },
      el(
        "nav",
        { className: "legal-nav", "aria-label": "On this page" },
        el("a", { href: "#/legal#privacy", className: "legal-nav-item active" }, "Privacy Policy"),
        el("a", { href: "#/legal#terms", className: "legal-nav-item" }, "Terms of Use")
      ),
      el(
        "article",
        { className: "legal-main" },
        el(
          "div",
          { className: "legal-back-row" },
          el("a", { href: backHref, className: "btn-pill btn-amber" }, createBackArrowIcon(), backLabel)
        ),
        el("h1", { id: "privacy" }, "Privacy Policy"),
        el("div", { className: "legal-updated" }, "Last updated 13 December 2026"),
        el("h3", {}, "What DueWise collects"),
        el(
          "p",
          {},
          "Your email address, a hashed password, and the deadlines you confirm and save: title, date, time, category, priority and status. DueWise also keeps a short log of each AI request, with the length of the text, the number of deadlines found and the time taken. The log does not contain your text."
        ),
        el("h3", {}, "Text you paste"),
        el(
          "p",
          {},
          "When you press Find deadlines, the text in the box is sent to Google's Gemini API so it can find dates and tasks. DueWise does not save the text after the result comes back. On the Gemini API free tier, Google may use submitted text to improve its products and human reviewers may read it, so do not paste anything private, and remove names, phone numbers and email addresses first."
        ),
        el("h3", {}, "What DueWise does not do"),
        el(
          "p",
          {},
          "DueWise is intended for people aged 18 or over and is not for under-18s. It does not sell your data, show advertising, or read your inbox. It only sees text you choose to paste."
        ),
        el("h3", {}, "Your choices"),
        el(
          "p",
          {},
          "You can edit or delete any deadline. You can export your open deadlines as a calendar file. You can delete your account in Settings, which removes your email, password hash, deadlines and request logs."
        ),
        el("h3", {}, "Contact"),
        el(
          "p",
          {},
          "Questions about this policy: open an issue on ",
          el(
            "a",
            {
              href: "https://github.com/Keerthana205/DueWise/issues",
              className: "settings-legal-link",
              target: "_blank",
              rel: "noopener noreferrer",
            },
            "GitHub Issues"
          ),
          "."
        ),
        el("hr", { className: "legal-rule" }),
        el("h1", { id: "terms" }, "Terms of Use"),
        el("div", { className: "legal-updated" }, "Last updated 13 December 2026"),
        el("h3", {}, "About the service"),
        el(
          "p",
          {},
          "DueWise is a free tool for people aged 18 or over (and is not for under-18s) that helps you keep track of deadlines. It is run by an individual developer and is provided as it is, with no promise that it will always be available."
        ),
        el("h3", {}, "AI results can be wrong"),
        el(
          "p",
          {},
          "The AI can misread dates, times and titles. DueWise asks you to review each result before saving, and you are responsible for checking it. Do not rely on DueWise alone for deadlines where a miss would cause serious loss, such as legal, medical or financial dates."
        ),
        el("h3", {}, "Fair use"),
        el(
          "p",
          {},
          "Each account can run a limited number of AI extractions a day. Do not try to bypass the limit, attack the service, or paste text you have no right to share."
        ),
        el("h3", {}, "Changes and closing your account"),
        el(
          "p",
          {},
          "These terms may change, and the date above will change with them. You can stop using DueWise and delete your account at any time."
        )
      )
    )
  );
}
