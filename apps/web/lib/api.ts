const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}/api/v1${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(options.headers ?? {}) },
    ...options,
  });

  // Auth-flow endpoints must not trigger a refresh loop; everything else (incl. /auth/me)
  // gets one silent refresh + retry so sessions survive access-token expiry.
  const isAuthFlow = /^\/auth\/(login|register|refresh|logout|forgot|reset)/.test(path);
  if (res.status === 401 && !isAuthFlow) {
    // try refresh once
    const refreshed = await fetch(`${API_URL}/api/v1/auth/refresh`, {
      method: "POST",
      credentials: "include",
    });
    if (refreshed.ok) {
      const retry = await fetch(`${API_URL}/api/v1${path}`, {
        credentials: "include",
        headers: { "Content-Type": "application/json", ...(options.headers ?? {}) },
        ...options,
      });
      if (retry.ok) return retry.json();
      return handleError(retry);
    }
    if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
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
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};
