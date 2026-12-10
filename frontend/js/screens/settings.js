import { clearToken, deleteAccount } from "../api.js";
import { el } from "../format.js";

export function renderSettingsScreen({ user, onSignedOut, navigate }) {
  const passwordInput = el("input", {
    id: "delete-password",
    className: "input",
    type: "password",
    autocomplete: "current-password",
    required: true,
  });
  const errorBox = el("div", { className: "panel-error", role: "alert", "aria-live": "assertive", hidden: true });
  const deleteBtn = el("button", { type: "submit", className: "btn-danger" }, "Delete account");

  const form = el(
    "form",
    {
      style: "display:flex;flex-direction:column;gap:14px;margin-top:16px;max-width:380px;",
      onSubmit: async (e) => {
        e.preventDefault();
        errorBox.hidden = true;
        if (!passwordInput.value) {
          errorBox.textContent = "Enter your current password to confirm.";
          errorBox.hidden = false;
          return;
        }
        deleteBtn.disabled = true;
        deleteBtn.textContent = "Deleting...";
        try {
          await deleteAccount(passwordInput.value);
          clearToken();
          onSignedOut();
          navigate("#/signin");
        } catch (err) {
          errorBox.textContent = err.detail || "Could not delete account.";
          errorBox.hidden = false;
        } finally {
          deleteBtn.disabled = false;
          deleteBtn.textContent = "Delete account";
        }
      },
    },
    errorBox,
    el("div", { className: "field" }, el("label", { for: "delete-password" }, "Current password"), passwordInput),
    el("div", {}, deleteBtn)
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
        el("h1", {}, "Account settings"),
        el("div", { className: "page-sub" }, "Manage your DueWise account.")
      )
    ),
    el(
      "div",
      { className: "content-primary", style: "max-width:640px;" },
      el(
        "div",
        { className: "panel" },
        el("h2", {}, "Signed-in account"),
        el("p", { className: "panel-body" }, user ? user.email : ""),
        el(
          "div",
          { className: "panel-actions" },
          el(
            "button",
            {
              type: "button",
              className: "btn-secondary",
              onClick: () => {
                clearToken();
                onSignedOut();
                navigate("#/signin");
              },
            },
            "Sign out"
          )
        )
      ),
      el(
        "div",
        { className: "panel-error" },
        el("h2", { style: "margin:0;font-size:17px;font-weight:600;color:var(--overdue);" }, "Delete account"),
        el(
          "p",
          { className: "panel-body" },
          "This permanently deletes your account, all saved deadlines, and your AI request counts. This cannot be undone."
        ),
        form
      )
    )
  );
}
