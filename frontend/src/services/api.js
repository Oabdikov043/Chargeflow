
const API_URL = import.meta.env.VITE_API_URL;

export async function apiRequest(path, options = {}) {
  if (!API_URL) {
    throw new Error("Backend API URL is not configured.");
  }

  const headers = new Headers(options.headers);
  const token = sessionStorage.getItem("chargeflow_token");

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  if (options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 204) {
    return null;
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`;

    try {
      const error = await response.json();
      message = error.message || error.error || message;
    } catch {
      // Response may not contain JSON.
    }

    throw new Error(message);
  }

  return response.json();
}
