// API клиент за модула „Заявки, сесии, план, предупреждения, отчети“ (Виктор).
// Използва JWT от backend-а на Маско: Authorization: Bearer <token>.
// Ползва същия токен като Login/AuthContext на Осман: sessionStorage["chargeflow_token"].
// Готов за екраните Requests, Sessions, Reports и Dashboard.

const TOKEN_KEY = "chargeflow_token";

function apiBase() {
  const raw = (import.meta.env.VITE_API_URL || "/api").replace(/\/+$/, "");
  return raw.endsWith("/api") ? raw : `${raw}/api`;
}

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function saveToken(token) {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  sessionStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(status, body) {
    super(
      body?.message ||
        body?.error ||
        (status === 401
          ? "Not signed in – please log in."
          : `Request failed (${status})`)
    );
    this.status = status;
    this.code = body?.code;
    this.details = body?.details;
  }
}

export async function api(path, { method = "GET", body, signal } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const response = await fetch(`${apiBase()}${path}`, {
    method,
    headers,
    signal,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (response.status === 204) return null;

  let data = null;
  try {
    data = await response.json();
  } catch {
    // няма JSON тяло
  }

  if (!response.ok) throw new ApiError(response.status, data);
  return data;
}

export const isStaff = (user) =>
  user?.role === "operator" || user?.role === "tech_admin";

// Удобни функции за страниците
export const ChargeFlowApi = {
  me: () => api("/auth/me"),
  chargePoints: () => api("/charge-points"),
  site: () => api("/site"),
  powerSummary: () => api("/power/summary"),

  requests: (status) =>
    api(`/requests${status ? `?status=${encodeURIComponent(status)}` : ""}`),
  createRequest: (payload) => api("/requests", { method: "POST", body: payload }),
  acceptRequest: (id, acceptPartial = false) =>
    api(`/requests/${id}/accept`, {
      method: "POST",
      body: { accept_partial: acceptPartial },
    }),
  rejectRequest: (id, reason) =>
    api(`/requests/${id}/reject`, { method: "POST", body: { reason } }),
  cancelRequest: (id) => api(`/requests/${id}/cancel`, { method: "POST", body: {} }),
  startRequest: (id) => api(`/requests/${id}/start`, { method: "POST", body: {} }),

  sessions: (status) =>
    api(`/sessions${status ? `?status=${encodeURIComponent(status)}` : ""}`),
  updateSessionProgress: (id, payload) =>
    api(`/sessions/${id}/progress`, { method: "PATCH", body: payload }),
  completeSession: (id) => api(`/sessions/${id}/complete`, { method: "POST", body: {} }),
  interruptSession: (id, reason) =>
    api(`/sessions/${id}/interrupt`, { method: "POST", body: { reason } }),

  currentPlan: () => api("/plans/current"),
  recomputePlan: () => api("/plans/recompute", { method: "POST", body: {} }),

  alerts: (unreadOnly = false) => api(`/alerts${unreadOnly ? "?unread=true" : ""}`),
  markAlertRead: (id) => api(`/alerts/${id}/read`, { method: "POST" }),

  events: (limit = 15) => api(`/events?limit=${limit}`),

  reportSummary: (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")
    ).toString();
    return api(`/reports/summary${query ? `?${query}` : ""}`);
  },
};
