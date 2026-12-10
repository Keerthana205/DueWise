import { checkHealth, loginUser, registerUser, setToken } from "../api.js";
import { el } from "../format.js";

export function createWordmark(size = 22) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 22 22");
  svg.setAttribute("aria-hidden", "true");

  const circle = document.createElementNS(ns, "circle");
  circle.setAttribute("cx", "11");
  circle.setAttribute("cy", "11");
  circle.setAttribute("r", "9.5");
  circle.setAttribute("fill", "none");
  circle.setAttribute("stroke", "#0F4C4F");
  circle.setAttribute("stroke-width", "2");

  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M11 11 V1.5 A9.5 9.5 0 0 1 20.5 11 Z");
  path.setAttribute("fill", "#0F4C4F");

  svg.appendChild(circle);
  svg.appendChild(path);

  return el("div", { className: "wordmark" }, svg, el("span", { className: "wordmark-text" }, "DueWise"));
}

function buildPreviewPanel() {
  return el(
    "section",
    { className: "auth-right", "aria-label": "Product preview" },
    el(
      "div",
      { className: "preview-wrap" },
      el("div", { className: "preview-heading" }, "Paste a message. DueWise finds the dates."),
      el(
        "div",
        { className: "preview-card" },
        el(
          "div",
          {
            className: "row-meta",
            style: "font-size:12px;letter-spacing:0.06em;text-transform:uppercase;font-weight:700;",
          },
          "Pasted on Wed 9 Dec"
        ),
        el(
          "p",
          { style: "margin:10px 0 0;font-size:15px;" },
          "Hi all, DBMS assignment 3 is due tomorrow 5 PM on the portal. The CN internal exam will be on 12th Dec, 9:30 AM, Hall B. Please carry your ID cards."
        )
      ),
      el(
        "div",
        { className: "preview-list-card" },
        el(
          "div",
          { className: "preview-list-head" },
          el("span", {}, "Found 2 deadlines"),
          el("span", {}, "Review before saving")
        ),
        el(
          "div",
          { className: "preview-row" },
          el(
            "div",
            { className: "row-main" },
            el("div", { className: "row-title" }, "DBMS assignment 3"),
            el("div", { className: "row-meta" }, "Student")
          ),
          el("div", { className: "row-due-date tabular" }, "Thu 10 Dec, 5:00 pm")
        ),
        el(
          "div",
          { className: "preview-row" },
          el(
            "div",
            { className: "row-main" },
            el("div", { className: "row-title" }, "Computer Networks internal exam"),
            el("div", { className: "row-meta" }, "Student, Hall B")
          ),
          el("div", { className: "row-due-date tabular" }, "Sat 12 Dec, 9:30 am")
        )
      )
    )
  );
}

export function renderAuthScreen(mode, { onSignedIn, navigate }) {
  const isRegister = mode === "register";
  const errorBox = el("div", { className: "panel-error", role: "alert", "aria-live": "assertive", hidden: true });
  const warmupBox = el(
    "div",
    {
      className: "notice-tint",
      style: "margin-bottom:18px;display:flex;flex-direction:column;gap:8px;",
      "aria-live": "polite",
    },
    el("div", { style: "font-size:13px;font-weight:600;color:var(--ink-2);" }, "Connecting to the server, this can take a few seconds"),
    el("div", { className: "skel-bar", style: "width:68%;" })
  );

  checkHealth(30000)
    .then(() => {
      warmupBox.hidden = true;
    })
    .catch(() => {
      warmupBox.textContent = "";
      warmupBox.appendChild(
        el(
          "div",
          { style: "font-size:13px;color:var(--muted);" },
          "Server is taking a moment to respond. You can still try signing in."
        )
      );
    });

  const emailInput = el("input", {
    id: "auth-email",
    className: "input",
    type: "email",
    autocomplete: "email",
    required: true,
    placeholder: "you@example.com",
  });
  const passwordInput = el("input", {
    id: "auth-password",
    className: "input",
    type: "password",
    autocomplete: isRegister ? "new-password" : "current-password",
    required: true,
    minlength: 8,
  });
  const confirmInput = isRegister
    ? el("input", {
        id: "auth-confirm",
        className: "input",
        type: "password",
        autocomplete: "new-password",
        required: true,
        minlength: 8,
      })
    : null;

  const submitBtn = el(
    "button",
    { className: "btn-primary btn-block", type: "submit" },
    isRegister ? "Create account" : "Sign in"
  );

  function showError(msg) {
    errorBox.textContent = "";
    errorBox.appendChild(el("div", { className: "panel-title" }, isRegister ? "Could not create account" : "Could not sign in"));
    errorBox.appendChild(el("p", { className: "panel-body" }, msg));
    errorBox.hidden = false;
  }

  const form = el(
    "form",
    {
      className: "auth-form",
      onSubmit: async (e) => {
        e.preventDefault();
        errorBox.hidden = true;
        const email = emailInput.value.trim();
        const password = passwordInput.value;

        if (isRegister) {
          if (password.length < 8) {
            showError("Password must be at least 8 characters long.");
            return;
          }
          if (password !== confirmInput.value) {
            showError("Passwords do not match.");
            return;
          }
        }

        submitBtn.disabled = true;
        submitBtn.textContent = isRegister ? "Creating account..." : "Signing in...";
        try {
          if (isRegister) {
            await registerUser(email, password);
          }
          const tokenData = await loginUser(email, password);
          setToken(tokenData.access_token);
          await onSignedIn();
          navigate("#/deadlines");
        } catch (err) {
          showError(err.detail || "Something went wrong. Please try again.");
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = isRegister ? "Create account" : "Sign in";
        }
      },
    },
    errorBox,
    el("div", { className: "field" }, el("label", { for: "auth-email" }, "Email"), emailInput),
    el("div", { className: "field" }, el("label", { for: "auth-password" }, "Password"), passwordInput),
    isRegister
      ? el(
          "div",
          { className: "field" },
          el("label", { for: "auth-confirm" }, "Confirm password"),
          confirmInput
        )
      : null,
    submitBtn
  );

  const switchLine = isRegister
    ? el(
        "p",
        { className: "auth-switch" },
        "Already have an account? ",
        el("a", { href: "#/signin" }, "Sign in")
      )
    : el(
        "p",
        { className: "auth-switch" },
        "New to DueWise? ",
        el("a", { href: "#/register" }, "Create an account")
      );

  const leftCol = el(
    "section",
    { className: "auth-left" },
    createWordmark(22),
    el(
      "div",
      { className: "auth-card" },
      el("h1", {}, isRegister ? "Create account" : "Sign in"),
      el(
        "p",
        { className: "auth-sub" },
        isRegister
          ? "Track deadlines from messages, emails and receipts."
          : "Welcome back. Your deadlines are where you left them."
      ),
      warmupBox,
      form,
      switchLine
    ),
    el(
      "p",
      { className: "auth-legal" },
      "By continuing you agree to the ",
      el("a", { href: "#/legal" }, "Terms"),
      " and the ",
      el("a", { href: "#/legal" }, "Privacy Policy"),
      "."
    )
  );

  return el("div", { className: "auth-shell" }, leftCol, buildPreviewPanel());
}
