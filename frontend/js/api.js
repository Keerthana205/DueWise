export const API_BASE = "http://127.0.0.1:8000";

const TOKEN_KEY = "duewise_token";

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  sessionStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(status, detail) {
    super(detail || `Request failed (${status})`);
    this.status = status;
    this.detail = detail || "";
  }
}

let onUnauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  onUnauthorizedHandler = fn;
}

async function apiRequest(path, options = {}) {
  const { method = "GET", body = null, auth = true, skipAuthRedirect = false } = options;
  const headers = {};
  if (body !== null) {
    headers["Content-Type"] = "application/json";
  }
  if (auth) {
    const token = getToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });
  } catch (_err) {
    throw new ApiError(503, "Unable to reach the server. Please try again.");
  }

  if (response.status === 401 && !skipAuthRedirect) {
    clearToken();
    if (onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }
    throw new ApiError(401, "Your session expired. Please sign in again.");
  }

  if (response.status === 204) {
    return null;
  }

  let data = null;
  try {
    data = await response.json();
  } catch (_err) {
    data = null;
  }

  if (!response.ok) {
    const detail =
      data && typeof data.detail === "string"
        ? data.detail
        : Array.isArray(data?.detail)
          ? data.detail.map((d) => d.msg).join(" ")
          : "Something went wrong.";
    throw new ApiError(response.status, detail);
  }

  return data;
}

export function registerUser(email, password) {
  return apiRequest("/auth/register", {
    method: "POST",
    body: { email, password },
    auth: false,
    skipAuthRedirect: true,
  });
}

export function loginUser(email, password) {
  return apiRequest("/auth/login", {
    method: "POST",
    body: { email, password },
    auth: false,
    skipAuthRedirect: true,
  });
}

export function getMe() {
  return apiRequest("/auth/me");
}

export function getUsage() {
  return apiRequest("/usage");
}

export function extractDeadlines(text) {
  return apiRequest("/extract", {
    method: "POST",
    body: { text },
  });
}

export function createDeadlines(items) {
  return apiRequest("/deadlines", {
    method: "POST",
    body: { items },
  });
}

export function listDeadlines({ status = "open", category = null } = {}) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (category) params.set("category", category);
  const qs = params.toString();
  return apiRequest(`/deadlines${qs ? `?${qs}` : ""}`);
}

export function updateDeadline(id, patch) {
  return apiRequest(`/deadlines/${id}`, {
    method: "PATCH",
    body: patch,
  });
}

export function deleteDeadline(id) {
  return apiRequest(`/deadlines/${id}`, {
    method: "DELETE",
  });
}

export function getSummary() {
  return apiRequest("/summary", {
    method: "POST",
  });
}

export function deleteAccount(password) {
  return apiRequest("/account", {
    method: "DELETE",
    body: { password },
    skipAuthRedirect: true,
  });
}

export async function exportIcsFile() {
  const token = getToken();
  const response = await fetch(`${API_BASE}/deadlines/export.ics`, {
    method: "GET",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (response.status === 401) {
    clearToken();
    if (onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }
    throw new ApiError(401, "Your session expired. Please sign in again.");
  }

  if (!response.ok) {
    throw new ApiError(response.status, "Could not export calendar file.");
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "duewise-deadlines.ics";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
