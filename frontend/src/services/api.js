const API_URL = import.meta.env.VITE_API_URL;

export async function apiRequest(path, options = {}) {
  if (!API_URL) {
    throw new Error("Backend API URL is not configured.");
  }

  const headers = new Headers(options.headers);

  if (options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_URL}${path}`, {
    credentials: "include",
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
      message = error.message || message;
    } catch {
      // The response may not contain JSON.
    }

    throw new Error(message);
  }

  return response.json();
}