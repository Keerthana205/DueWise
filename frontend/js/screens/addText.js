import { extractDeadlines } from "../api.js";
import { el, formatShortTodayKolkata } from "../format.js";

function buildExtractSkeleton() {
  const row = (w1, w2) =>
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
      el("div", { className: "skel-due" })
    );

  return el(
    "div",
    { className: "list-card", "aria-live": "polite" },
    el(
      "div",
      { style: "padding:18px 20px;display:flex;flex-direction:column;gap:4px;" },
      el("div", { style: "font-weight:600;" }, "Reading your text"),
      el("div", { style: "font-size:14px;color:var(--muted);" }, "This usually takes a few seconds. You can leave the page open.")
    ),
    row(58, 34),
    row(72, 28),
    row(46, 40)
  );
}

export function renderAddTextScreen({ setReviewItems, refreshUsage, navigate }) {
  const textarea = el("textarea", {
    id: "paste-text",
    className: "textarea",
    rows: 9,
    maxlength: 2000,
    placeholder: "Paste a message, email, syllabus line or receipt...",
  });
  const charCount = el("span", { className: "tabular" }, "0 of 2,000 characters");
  const stateSlot = el("div", { "aria-live": "polite" });
  const findBtn = el("button", { type: "button", className: "btn-primary" }, "Find deadlines");

  textarea.addEventListener("input", () => {
    charCount.textContent = `${textarea.value.length.toLocaleString()} of 2,000 characters`;
  });

  async function runExtraction() {
    const raw = textarea.value;
    if (!raw.trim()) {
      stateSlot.textContent = "";
      stateSlot.appendChild(
        el(
          "div",
          { className: "panel-error", role: "alert" },
          el("div", { className: "panel-title" }, "Paste some text first"),
          el("p", { className: "panel-body" }, "Enter up to 2,000 characters, or use manual entry.")
        )
      );
      return;
    }

    findBtn.disabled = true;
    stateSlot.textContent = "";
    stateSlot.appendChild(buildExtractSkeleton());

    try {
      const res = await extractDeadlines(raw);
      if (refreshUsage) await refreshUsage();
      const items = res.deadlines || [];
      if (items.length === 0) {
        stateSlot.textContent = "";
        stateSlot.appendChild(
          el(
            "div",
            { className: "panel-notice" },
            el("div", { className: "panel-title" }, "No deadline found in that text"),
            el(
              "p",
              { className: "panel-body" },
              "DueWise looks for a task and a date. Try pasting the full message, or include the line that mentions when something is due."
            ),
            el(
              "div",
              { className: "panel-actions" },
              el("a", { href: "#/manual", className: "btn-secondary" }, "Add manually")
            )
          )
        );
        return;
      }

      setReviewItems(items);
      navigate("#/review");
    } catch (err) {
      if (err.status === 401) return;
      if (refreshUsage) await refreshUsage();
      stateSlot.textContent = "";

      if (err.status === 429) {
        stateSlot.appendChild(
          el(
            "div",
            { className: "panel-notice", role: "alert" },
            el("div", { className: "panel-title" }, "Daily limit reached"),
            el(
              "p",
              { className: "panel-body" },
              err.detail || "You have reached today's AI limit. Manual entry and your existing deadlines still work."
            ),
            el(
              "div",
              { className: "panel-actions" },
              el("a", { href: "#/manual", className: "btn-primary" }, "Add manually")
            )
          )
        );
        return;
      }

      const heading =
        err.status === 502
          ? "Could not read structured deadlines"
          : "The AI service is busy right now";
      stateSlot.appendChild(
        el(
          "div",
          { className: "panel-error", role: "alert" },
          el("div", { className: "panel-title" }, heading),
          el(
            "p",
            { className: "panel-body" },
            "Your text was not saved and nothing was added to your list. Try again in a minute, or add the deadline yourself. Manual entry does not use the AI service."
          ),
          el(
            "div",
            { className: "panel-actions" },
            el("button", { type: "button", className: "btn-primary", onClick: () => runExtraction() }, "Try again"),
            el("a", { href: "#/manual", className: "btn-secondary" }, "Add manually")
          )
        )
      );
    } finally {
      findBtn.disabled = false;
    }
  }

  findBtn.addEventListener("click", runExtraction);

  const primary = el(
    "section",
    { className: "content-primary" },
    el(
      "div",
      { className: "field", style: "gap:8px;" },
      el("label", { for: "paste-text" }, "Text to read"),
      textarea,
      el(
        "div",
        { style: "display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;font-size:13px;color:var(--muted);" },
        el("span", {}, `Dates are read from today, ${formatShortTodayKolkata()}, time zone Asia/Kolkata.`),
        charCount
      )
    ),
    el(
      "div",
      { className: "notice-tint" },
      el("div", { style: "font-size:14px;font-weight:600;" }, "Your text leaves this device"),
      el(
        "p",
        { style: "margin:4px 0 0;font-size:14px;color:var(--ink-2);" },
        "The text above is sent to a third-party AI provider so it can find deadlines. DueWise does not store it after extraction. Remove names, phone numbers and anything private before you paste. ",
        el("a", { href: "#/legal", style: "color:var(--accent);font-weight:600;" }, "Read the Privacy Policy")
      )
    ),
    el(
      "div",
      { style: "display:flex;flex-wrap:wrap;gap:10px;" },
      findBtn,
      el("a", { href: "#/deadlines", className: "btn-secondary" }, "Cancel")
    ),
    stateSlot
  );

  const examples = el(
    "aside",
    { className: "content-rail panel", "aria-label": "Examples" },
    el("h2", {}, "What you can paste"),
    el(
      "div",
      { style: "margin-top:14px;display:flex;flex-direction:column;" },
      el(
        "div",
        { style: "padding:12px 0;border-top:1px solid var(--border);" },
        el("div", { style: "font-size:12px;letter-spacing:0.06em;text-transform:uppercase;font-weight:700;color:var(--muted);" }, "Class group message"),
        el("div", { style: "margin-top:4px;font-size:14px;" }, '"Record submission by Monday 4 PM, no extensions."')
      ),
      el(
        "div",
        { style: "padding:12px 0;border-top:1px solid var(--border);" },
        el("div", { style: "font-size:12px;letter-spacing:0.06em;text-transform:uppercase;font-weight:700;color:var(--muted);" }, "Work email"),
        el("div", { style: "margin-top:4px;font-size:14px;" }, '"Please share the draft by EOD Tuesday and the final on the 18th."')
      ),
      el(
        "div",
        { style: "padding:12px 0;border-top:1px solid var(--border);" },
        el("div", { style: "font-size:12px;letter-spacing:0.06em;text-transform:uppercase;font-weight:700;color:var(--muted);" }, "Subscription receipt"),
        el("div", { style: "margin-top:4px;font-size:14px;" }, '"Your plan renews on 14 Jan 2027 at Rs 649."')
      )
    )
  );

  return el(
    "div",
    { className: "main-col" },
    el(
      "header",
      { className: "page-header" },
      el(
        "div",
        {},
        el("h1", {}, "Add from text"),
        el("div", { className: "page-sub" }, "Paste a message, email, syllabus line or receipt. You review everything before it is saved.")
      )
    ),
    el("div", { className: "content-grid" }, primary, examples)
  );
}
