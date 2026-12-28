"use client";

const ACCESS_KEY = "mh.auth.access";
const REFRESH_KEY = "mh.auth.refresh";
const USER_KEY = "mh.auth.user";

function apiBase() {
  if (typeof window !== "undefined") {
    // In browser: always use same-origin relative path so frontend never reveals backend host/port
    return "";
  }
  return (
    process.env.INTERNAL_API_BASE?.replace(/\/+$/, "") ||
    process.env.NEXT_PUBLIC_API_BASE?.replace(/\/+$/, "") ||
    "http://127.0.0.1:8787"
  );
}

export function getStoredSession() {
  if (typeof window === "undefined") return null;
  try {
    const access = localStorage.getItem(ACCESS_KEY);
    const refresh = localStorage.getItem(REFRESH_KEY);
    const userRaw = localStorage.getItem(USER_KEY);
    if (!access && !refresh) return null;
    return {
      access_token: access,
      refresh_token: refresh,
      user: userRaw ? JSON.parse(userRaw) : null,
    };
  } catch {
    return null;
  }
}

export function storeSession(tokens) {
  if (typeof window === "undefined") return;
  if (tokens?.access_token) localStorage.setItem(ACCESS_KEY, tokens.access_token);
  if (tokens?.refresh_token) localStorage.setItem(REFRESH_KEY, tokens.refresh_token);
  if (tokens?.user) localStorage.setItem(USER_KEY, JSON.stringify(tokens.user));
}

export function clearSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
  try {
    localStorage.removeItem("active_profile");
  } catch {}
}

export async function authFetch(path, { method = "GET", body, token, retry = true } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const access = token || getStoredSession()?.access_token;
  if (access) headers.Authorization = `Bearer ${access}`;

  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  if (res.status === 401 && retry && getStoredSession()?.refresh_token) {
    const refreshed = await refreshSession();
    if (refreshed) {
      return authFetch(path, { method, body, retry: false });
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    let message = data.error;
    if (
      !message ||
      /smtp|prisma|database|sql|worker|relay|upstream|connect|econnrefused/i.test(message)
    ) {
      if (res.status >= 500) {
        message = "Service temporarily unavailable. Please try again later.";
      } else if (!message) {
        message = `Request failed (${res.status})`;
      }
    }
    const err = new Error(message);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

let activeRefreshPromise = null;

export async function refreshSession() {
  const session = getStoredSession();
  if (!session?.refresh_token) return null;
  if (activeRefreshPromise) return activeRefreshPromise;

  activeRefreshPromise = (async () => {
    try {
      const data = await fetch(`${apiBase()}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ refresh_token: session.refresh_token }),
      }).then((r) => r.json());
      if (!data.access_token) {
        clearSession();
        return null;
      }
      storeSession(data);
      return data;
    } catch {
      clearSession();
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

export async function signup({ email, password, display_name }) {
  const data = await authFetch("/api/auth/signup", {
    method: "POST",
    body: { email, password, display_name },
    retry: false,
  });
  storeSession(data);
  return data;
}

export async function login({ email, password }) {
  const data = await authFetch("/api/auth/login", {
    method: "POST",
    body: { email, password },
    retry: false,
  });
  storeSession(data);
  return data;
}

/** Finish Google sign-in: trade the one-time code from the redirect for a session. */
export async function exchangeSignInCode(code) {
  const data = await authFetch("/api/auth/exchange", {
    method: "POST",
    body: { code },
    retry: false,
  });
  storeSession(data);
  return data;
}

export async function logout() {
  const session = getStoredSession();
  try {
    if (session?.refresh_token) {
      await authFetch("/api/auth/logout", {
        method: "POST",
        body: { refresh_token: session.refresh_token },
        retry: false,
      });
    }
  } catch {
    /* ignore */
  }
  clearSession();
}

export async function fetchMe() {
  return authFetch("/api/auth/me");
}

export async function verifyEmail(token) {
  return authFetch("/api/auth/verify-email", {
    method: "POST",
    body: { token },
    retry: false,
  });
}

export async function resendVerification() {
  return authFetch("/api/auth/resend-verification", { method: "POST" });
}

export async function setPassword(password) {
  return authFetch("/api/auth/set-password", {
    method: "POST",
    body: { password },
  });
}

export function googleStartUrl({ client = "web", redirect = "" } = {}) {
  const back = redirect && redirect !== "/profiles" ? `&redirect=${encodeURIComponent(redirect)}` : "";
  return `${apiBase()}/api/auth/google/start?client=${encodeURIComponent(client)}&flow=code${back}`;
}

export async function linkGoogle() {
  return authFetch("/api/auth/link/google?flow=code", {
    method: "POST",
    body: {},
  });
}

export async function syncGet(path) {
  return authFetch(path);
}

export async function syncPut(path, items, extra = {}) {
  const body = Array.isArray(items)
    ? { items, ...extra }
    : items && typeof items === "object"
    ? { ...items, ...extra }
    : { ...extra };
  return authFetch(path, {
    method: "PUT",
    body,
  });
}

export async function syncDelete(path) {
  return authFetch(path, {
    method: "DELETE",
  });
}
