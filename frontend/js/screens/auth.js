import { checkHealth, loginUser, registerUser, setToken } from "../api.js";
import { createConcentricCircles, createLogo, el } from "../format.js";

function buildHeroIllustration() {
  const stack = el(
    "div",
    { className: "illus-cards-stack" },
    el(
      "div",
      { className: "illus-card" },
      el("span", { className: "illus-card-circle" }),
      el(
        "div",
        { className: "min-w-0" },
        el("div", { className: "illus-card-title" }, "DBMS assignment 3"),
        el("div", { className: "illus-card-sub illus-card-sub-red" }, "Today, 5:00 pm")
      ),
      el("span", { className: "illus-pill-amber tabular" }, "1:40 left")
    ),
    el(
      "div",
      { className: "illus-card" },
      el("span", { className: "illus-card-circle" }),
      el(
        "div",
        { className: "min-w-0" },
        el("div", { className: "illus-card-title" }, "CN internal exam"),
        el("div", { className: "illus-card-sub" }, "Sat 12 Dec, 9:30 am")
      )
    ),
    el(
      "div",
      { className: "illus-card" },
      el("span", { className: "illus-card-circle" }),
      el(
        "div",
        { className: "min-w-0" },
        el("div", { className: "illus-card-title" }, "Mini project review"),
        el("div", { className: "illus-card-sub" }, "Wed 16 Dec, 2:00 pm")
      )
    )
  );

  const countdownBox = el(
    "div",
    { className: "illus-countdown-box" },
    el("div", { className: "illus-countdown-num tabular" }, "1:40"),
    el("div", { className: "illus-countdown-sub" }, "hours left for DBMS assignment 3")
  );

  return el(
    "section",
    { className: "auth-right", "aria-hidden": "true" },
    createConcentricCircles("br", 320),
    el(
      "div",
      { className: "auth-hero-inner" },
      el(
        "div",
        { className: "hero-headline" },
        el("div", {}, "Paste."),
        el("div", {}, "Find."),
        el("div", { className: "hero-headline-amber" }, "Track.")
      ),
      el("div", { className: "auth-illus-compact" }, stack, countdownBox)
    )
  );
}

export function renderAuthScreen(mode, { onSignedIn, navigate }) {
  const isRegister = mode === "register";
  const errorBox = el("div", { className: "error-card", role: "alert", "aria-live": "assertive", hidden: true });
  const warmupBox = el(
    "div",
    {
      className: "surface-card warmup-card",
      "aria-live": "polite",
    },
    el("div", { className: "warmup-title" }, "Connecting to the server, this can take a few seconds"),
    el("div", { className: "skel-bar w-68" })
  );

  checkHealth(30000)
    .then(() => {
      warmupBox.hidden = true;
    })
    .catch(() => {
      if (!errorBox.hidden) return;
      warmupBox.textContent = "";
      warmupBox.appendChild(
        el(
          "div",
          { className: "warmup-sub" },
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
  const adultCheckbox = isRegister
    ? el("input", {
        id: "auth-adult",
        type: "checkbox",
        required: true,
      })
    : null;

  const submitBtn = el(
    "button",
    { className: "btn-pill btn-teal btn-block btn-h-48", type: "submit" },
    isRegister ? "Create account" : "Sign in"
  );

  function showError(msg) {
    warmupBox.hidden = true;
    errorBox.textContent = "";
    errorBox.appendChild(
      el("div", { className: "auth-err-title" }, isRegister ? "Could not create account" : "Could not sign in")
    );
    errorBox.appendChild(el("p", { className: "auth-err-body" }, msg));
    errorBox.hidden = false;
  }

  const form = el(
    "form",
    {
      className: "auth-form",
      onSubmit: async (e) => {
        e.preventDefault();
        errorBox.hidden = true;
        warmupBox.hidden = true;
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
          if (!adultCheckbox.checked) {
            showError("You must confirm you are 18 or older to create an account.");
            return;
          }
        }

        submitBtn.disabled = true;
        submitBtn.textContent = isRegister ? "Creating account..." : "Signing in...";
        try {
          if (isRegister) {
            await registerUser(email, password, adultCheckbox.checked);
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
    isRegister
      ? el(
          "label",
          { for: "auth-adult", className: "flex-row-center-10" },
          adultCheckbox,
          el("span", {}, "I confirm I am 18 or older")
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
    createLogo("light", 22),
    el(
      "div",
      { className: "auth-card" },
      el("h1", {}, isRegister ? "Create account" : "Sign in"),
      warmupBox,
      form,
      switchLine
    ),
    el(
      "p",
      { className: "auth-legal" },
      el("a", { href: "#/legal#terms" }, "Terms"),
      " · ",
      el("a", { href: "#/legal#privacy" }, "Privacy Policy")
    )
  );

  return el("div", { className: "auth-shell" }, leftCol, buildHeroIllustration());
}
