const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

let refreshPromise: Promise<boolean> | null = null;

async function doRefresh(): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/api/v1/auth/refresh`, {
      method: "POST",
      credentials: "include",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

async function request<T>(path: string, options: RequestInit = {}, isForm = false): Promise<T> {
  const res = await fetch(`${API_URL}/api/v1${path}`, {
    credentials: "include",
    headers: isForm ? options.headers : { "Content-Type": "application/json", ...(options.headers ?? {}) },
    ...options,
  });

  // Auth-flow endpoints must not trigger a refresh loop; everything else (incl. /auth/me)
  // gets one silent refresh + retry so sessions survive access-token expiry.
  const isAuthFlow = /^\/auth\/(login|register|refresh|logout|forgot|reset|google)/.test(path);
  if (res.status === 401 && !isAuthFlow) {
    // Single-flight: concurrent 401s (e.g. end-of-call burst) share ONE refresh.
    // Without this, parallel refreshes race the rotating refresh token and the
    // losers get logged out.
    refreshPromise ??= doRefresh().finally(() => { refreshPromise = null; });
    const refreshed = await refreshPromise;
    if (refreshed) {
      const retry = await fetch(`${API_URL}/api/v1${path}`, {
        credentials: "include",
        headers: isForm ? options.headers : { "Content-Type": "application/json", ...(options.headers ?? {}) },
        ...options,
      });
      if (retry.ok) return retry.json();
      return handleError(retry);
    }
    // Only hard-redirect on protected app routes — public pages (landing,
    // login, register…) must be reachable while logged out. AuthGuard handles
    // soft redirects for protected pages.
    const PUBLIC_PATHS = ["/", "/login", "/register", "/forgot-password", "/reset-password", "/verify-email"];
    if (typeof window !== "undefined" && !PUBLIC_PATHS.includes(window.location.pathname)) {
      window.location.href = "/login";
    }
    throw new ApiError(401, "UNAUTHORIZED", "Session expired");
  }

  if (!res.ok) return handleError(res);
  if (res.status === 204) return undefined as T;
  return res.json();
}

async function handleError(res: Response): Promise<never> {
  let body: { code?: string; message?: string } = {};
  try {
    body = await res.json();
  } catch {
    /* ignore */
  }
  throw new ApiError(res.status, body.code ?? "ERROR", body.message ?? res.statusText);
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: body ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "DELETE", body: body ? JSON.stringify(body) : undefined }),
  /** Multipart upload — do NOT set Content-Type (browser sets the boundary). */
  upload: <T>(path: string, form: FormData) =>
    request<T>(path, { method: "POST", body: form }, true),
};
