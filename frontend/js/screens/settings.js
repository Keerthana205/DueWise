import { clearToken, deleteAccount } from "../api.js";
import { createSignOutIcon, el } from "../format.js";

export function renderSettingsScreen({ user, usage, onSignedOut, navigate }) {
  let confirmingDelete = false;
  const usedVal = usage ? usage.used : 0;
  const limitVal = usage ? usage.limit : 30;

  const passwordInput = el("input", {
    id: "delete-password",
    className: "input",
    type: "password",
    autocomplete: "current-password",
    required: true,
  });
  const errorBox = el("div", { className: "error-card", role: "alert", "aria-live": "assertive", hidden: true });
  const deleteSubmitBtn = el("button", { type: "submit", className: "btn-pill btn-danger" }, "Delete my account");
  const deleteSlot = el("div", {});

  function renderDeleteArea() {
    deleteSlot.textContent = "";
    if (!confirmingDelete) {
      deleteSlot.appendChild(
        el(
          "div",
          { className: "mt-16" },
          el(
            "button",
            {
              type: "button",
              className: "btn-pill btn-outline-red",
              onClick: () => {
                confirmingDelete = true;
                renderDeleteArea();
              },
            },
            "Delete account"
          )
        )
      );
      return;
    }

    const cancelBtn = el(
      "button",
      {
        type: "button",
        className: "btn-pill btn-outline-line",
        onClick: () => {
          confirmingDelete = false;
          errorBox.hidden = true;
          passwordInput.value = "";
          renderDeleteArea();
        },
      },
      "Cancel"
    );

    const form = el(
      "form",
      {
        className: "settings-form",
        onSubmit: async (e) => {
          e.preventDefault();
          errorBox.hidden = true;
          if (!passwordInput.value) {
            errorBox.textContent = "Enter your current password to confirm.";
            errorBox.hidden = false;
            return;
          }
          deleteSubmitBtn.disabled = true;
          deleteSubmitBtn.textContent = "Deleting...";
          try {
            await deleteAccount(passwordInput.value);
            clearToken();
            onSignedOut();
            navigate("#/signin");
          } catch (err) {
            errorBox.textContent = err.detail || "Could not delete account.";
            errorBox.hidden = false;
          } finally {
            deleteSubmitBtn.disabled = false;
            deleteSubmitBtn.textContent = "Delete my account";
          }
        },
      },
      errorBox,
      el("div", { className: "field" }, el("label", { for: "delete-password" }, "Password"), passwordInput),
      el("div", { className: "flex-row-gap-10" }, deleteSubmitBtn, cancelBtn)
    );

    deleteSlot.appendChild(
      el(
        "div",
        { className: "delete-confirm-card" },
        el(
          "p",
          { className: "card-body-muted" },
          "This permanently deletes your account, deadlines and request logs. This cannot be undone."
        ),
        form
      )
    );
  }

  renderDeleteArea();

  return el(
    "main",
    { className: "main-col" },
    el("h1", { className: "page-title-xl" }, "Settings"),
    el(
      "div",
      { className: "content-primary max-w-620" },
      el(
        "div",
        { className: "surface-card" },
        el("h2", { className: "card-title-18" }, "Signed-in account"),
        el("p", { className: "card-body-muted-6" }, user ? user.email : ""),
        el("p", { className: "card-body-muted-16 tabular" }, `${usedVal} of ${limitVal} AI requests used today`),
        el(
          "button",
          {
            type: "button",
            className: "btn-pill btn-outline-teal",
            onClick: () => {
              clearToken();
              onSignedOut();
              navigate("#/signin");
            },
          },
          createSignOutIcon(),
          "Sign out"
        )
      ),
      el(
        "div",
        { className: "surface-card" },
        el("h2", { className: "card-title-18" }, "Legal"),
        el(
          "div",
          { className: "settings-legal-links" },
          el("a", { href: "#/legal#privacy", className: "settings-legal-link" }, "Privacy Policy"),
          el("a", { href: "#/legal#terms", className: "settings-legal-link" }, "Terms of Use")
        )
      ),
      el("hr", { className: "settings-divider" }),
      el(
        "div",
        { className: "error-card" },
        el("h2", { className: "card-title-18-red" }, "Delete account"),
        el(
          "p",
          { className: "card-body-muted-6" },
          "Permanently remove your account and all saved deadlines."
        ),
        deleteSlot
      )
    )
  );
}
