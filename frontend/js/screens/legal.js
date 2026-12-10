import { getToken } from "../api.js";
import { el } from "../format.js";
import { createWordmark } from "./auth.js";

export function renderLegalScreen() {
  const backHref = getToken() ? "#/deadlines" : "#/signin";
  const backLabel = getToken() ? "Back to deadlines" : "Back to sign in";

  return el(
    "div",
    { className: "legal-shell" },
    el(
      "header",
      { className: "legal-header" },
      createWordmark(22),
      el("a", { href: backHref, className: "btn-link" }, backLabel)
    ),
    el(
      "div",
      { className: "legal-layout" },
      el(
        "nav",
        { className: "legal-nav", "aria-label": "On this page" },
        el(
          "div",
          { style: "font-size:12px;letter-spacing:0.06em;text-transform:uppercase;font-weight:700;color:var(--muted);padding:0 0 8px;" },
          "On this page"
        ),
        el("a", { href: "#/legal#privacy", className: "nav-item active" }, "Privacy Policy"),
        el("a", { href: "#/legal#terms", className: "nav-item" }, "Terms of Use")
      ),
      el(
        "article",
        { className: "legal-article" },
        el("h1", { id: "privacy" }, "Privacy Policy"),
        el("div", { style: "margin-top:6px;font-size:14px;color:var(--muted);" }, "Last updated 10 December 2026"),
        el("h2", {}, "What DueWise collects"),
        el(
          "p",
          {},
          "Your email address, a hashed password, and the deadlines you confirm and save: title, date, time, category, priority and status. DueWise also keeps a short log of each AI request, with the length of the text, the number of deadlines found and the time taken. The log does not contain your text."
        ),
        el("h2", {}, "Text you paste"),
        el(
          "p",
          {},
          "When you press Find deadlines, the text in the box is sent to a third-party AI provider, Google (Gemini API), so it can find dates and tasks. DueWise does not save the text after the result comes back. The provider handles the text under its own terms, so do not paste anything private, and remove names, phone numbers and email addresses first."
        ),
        el("h2", {}, "What DueWise does not do"),
        el(
          "p",
          {},
          "It does not sell your data, show advertising, or read your inbox. It only sees text you choose to paste."
        ),
        el("h2", {}, "Your choices"),
        el(
          "p",
          {},
          "You can edit or delete any deadline. You can export your open deadlines as a calendar file. You can delete your account in Settings, which removes your email, password hash, deadlines and request logs."
        ),
        el("h2", {}, "Contact"),
        el("p", {}, "Questions about this policy: [contact email to be added]."),
        el(
          "div",
          { id: "terms", style: "margin:48px 0 0;padding-top:32px;border-top:1px solid var(--border);" },
          el("h1", {}, "Terms of Use"),
          el("div", { style: "margin-top:6px;font-size:14px;color:var(--muted);" }, "Last updated 10 December 2026"),
          el("h2", {}, "About the service"),
          el(
            "p",
            {},
            "DueWise is a free tool that helps you keep track of deadlines. It is run by an individual developer and is provided as it is, with no promise that it will always be available."
          ),
          el("h2", {}, "AI results can be wrong"),
          el(
            "p",
            {},
            "The AI can misread dates, times and titles. DueWise asks you to review each result before saving, and you are responsible for checking it. Do not rely on DueWise alone for deadlines where a miss would cause serious loss, such as legal, medical or financial dates."
          ),
          el("h2", {}, "Fair use"),
          el(
            "p",
            {},
            "Each account can run a limited number of AI extractions a day. Do not try to bypass the limit, attack the service, or paste text you have no right to share."
          ),
          el("h2", {}, "Changes and closing your account"),
          el(
            "p",
            {},
            "These terms may change, and the date above will change with them. You can stop using DueWise and delete your account at any time."
          )
        )
      )
    )
  );
}
