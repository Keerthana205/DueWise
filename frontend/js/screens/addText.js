import { extractDeadlines } from "../api.js";
import { el } from "../format.js";

function buildExtractSkeleton() {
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
    { className: "skel-card", "aria-live": "polite" },
    el(
      "div",
      { className: "skel-head" },
      el("span", { className: "spinner", "aria-hidden": "true" }),
      el("span", {}, "Reading your text")
    ),
    row(58, 34),
    row(72, 28),
    row(46, 40)
  );
}

function buildRightIllustration() {
  return el(
    "aside",
    { className: "add-illus-panel", "aria-hidden": "true" },
    el(
      "div",
      { className: "illus-note-card" },
      el("div", { className: "illus-line w-78" }),
      el("div", { className: "illus-line illus-line-amber w-62" }),
      el("div", { className: "illus-line w-88" }),
      el("div", { className: "illus-line illus-line-amber w-70" })
    ),
    el(
      "div",
      { className: "illus-cards-stack" },
      el(
        "div",
        { className: "illus-card" },
        el("span", { className: "illus-card-circle" }),
        el(
          "div",
          {},
          el("div", { className: "illus-card-title" }, "DBMS assignment 3"),
          el("div", { className: "illus-card-sub illus-card-sub-red" }, "Today, 5:00 pm")
        )
      ),
      el(
        "div",
        { className: "illus-card" },
        el("span", { className: "illus-card-circle" }),
        el(
          "div",
          {},
          el("div", { className: "illus-card-title" }, "CN internal exam"),
          el("div", { className: "illus-card-sub" }, "Sat 12 Dec, 9:30 am")
        )
      )
    )
  );
}

export function renderAddTextScreen({ setReviewItems, refreshUsage, usage, navigate }) {
  const textarea = el("textarea", {
    id: "paste-text",
    className: "textarea-plain",
    rows: 8,
    maxlength: 2000,
    placeholder: "Paste a message, email, syllabus line or receipt...",
  });
  const charCount = el("div", { className: "tabular char-counter" }, "0 / 2,000");
  const stateSlot = el("div", { "aria-live": "polite" });
  const findBtn = el("button", { type: "button", className: "btn-pill btn-teal" }, "Find deadlines");
  const mobileFindBtn = el("button", { type: "button", className: "btn-pill btn-teal btn-block" }, "Find deadlines");

  const usedVal = usage ? usage.used : 0;
  const limitVal = usage ? usage.limit : 30;
  const mobileUsageLine = el(
    "div",
    { className: "mobile-usage-line tabular" },
    `${usedVal} of ${limitVal} AI requests used today`
  );

  textarea.addEventListener("input", () => {
    charCount.textContent = `${textarea.value.length.toLocaleString()} / 2,000`;
  });

  async function runExtraction() {
    const raw = textarea.value;
    if (!raw.trim()) {
      stateSlot.textContent = "";
      stateSlot.appendChild(
        el(
          "div",
          { className: "error-card", role: "alert" },
          el("div", { className: "card-title-16" }, "Paste some text first"),
          el("p", { className: "card-body-muted" }, "Enter up to 2,000 characters, or add a deadline manually.")
        )
      );
      return;
    }

    findBtn.disabled = true;
    mobileFindBtn.disabled = true;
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
            { className: "surface-card" },
            el("div", { className: "card-title-16" }, "No deadline found in that text"),
            el("p", { className: "card-body-muted" }, "Try the full message, including the line with the date.")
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
        const curUsed = usage ? usage.used : 30;
        const curLimit = usage ? usage.limit : 30;
        stateSlot.appendChild(
          el(
            "div",
            { className: "amber-limit-card", role: "alert" },
            el(
              "div",
              {},
              el("div", { className: "card-title-16" }, "Daily limit reached"),
              el("p", { className: "mt-4" }, "Resets at midnight IST. Manual entry still works.")
            ),
            el(
              "div",
              { className: "amber-limit-right" },
              el("div", { className: "amber-limit-count tabular" }, `${curUsed}/${curLimit}`),
              el("div", { className: "amber-limit-used" }, "used")
            )
          )
        );
        return;
      }

      stateSlot.appendChild(
        el(
          "div",
          { className: "error-card", role: "alert" },
          el("div", { className: "card-title-16" }, "The AI service is busy right now"),
          el("p", { className: "card-body-muted" }, "Nothing was saved. Try again in a minute, or add it yourself."),
          el(
            "div",
            { className: "flex-row-gap-10 mt-14" },
            el("button", { type: "button", className: "btn-pill btn-teal", onClick: () => runExtraction() }, "Try again"),
            el("a", { href: "#/manual", className: "btn-pill btn-outline-line" }, "Add manually")
          )
        )
      );
    } finally {
      findBtn.disabled = false;
      mobileFindBtn.disabled = false;
    }
  }

  findBtn.addEventListener("click", runExtraction);
  mobileFindBtn.addEventListener("click", runExtraction);

  const primary = el(
    "section",
    { className: "content-primary" },
    el(
      "div",
      { className: "textarea-card" },
      el("label", { for: "paste-text", className: "textarea-lbl" }, "Text to read"),
      textarea,
      charCount
    ),
    el(
      "div",
      { className: "teal-notice-card" },
      el("div", { className: "teal-notice-title" }, el("span", { className: "amber-dot", "aria-hidden": "true" }), "Your text leaves this device"),
      el(
        "p",
        { className: "teal-notice-body" },
        "It is sent to a third-party AI provider to find deadlines, and is not stored. ",
        el("a", { href: "#/legal#privacy", className: "teal-notice-link" }, "Privacy Policy")
      )
    ),
    mobileUsageLine,
    el(
      "div",
      { className: "header-actions" },
      findBtn,
      el(
        "button",
        {
          type: "button",
          className: "btn-pill btn-outline-line",
          onClick: () => {
            textarea.value = "";
            charCount.textContent = "0 / 2,000";
            stateSlot.textContent = "";
            textarea.focus();
          },
        },
        "Clear"
      )
    ),
    stateSlot
  );

  return el(
    "main",
    { className: "main-col" },
    el("h1", { className: "page-title-xl" }, "Add from text"),
    el("div", { className: "content-grid" }, primary, buildRightIllustration()),
    el("div", { className: "mobile-bottom-bar" }, mobileFindBtn)
  );
}
