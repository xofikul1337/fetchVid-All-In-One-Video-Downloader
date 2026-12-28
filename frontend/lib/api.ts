const FALLBACK_API_BASE = "";

export function getApiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }

  if (typeof window === "undefined") {
    return FALLBACK_API_BASE;
  }

  const host = window.location.hostname;
  if (!host) {
    return FALLBACK_API_BASE;
  }

  return FALLBACK_API_BASE;
}

export function getFrontendBase(): string {
  if (typeof window !== "undefined" && window.location.origin) {
    const host = window.location.hostname;
    if (host && host !== "localhost" && host !== "127.0.0.1") {
      return window.location.origin.replace(/\/+$/, "");
    }
  }

  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (configured) {
    try {
      const apiUrl = new URL(configured);
      if (apiUrl.hostname && apiUrl.hostname !== "localhost" && apiUrl.hostname !== "127.0.0.1") {
        const port = typeof window !== "undefined" && window.location.port ? window.location.port : "3000";
        return `${apiUrl.protocol}//${apiUrl.hostname}${port ? `:${port}` : ""}`;
      }
    } catch {
      return "http://127.0.0.1:3000";
    }
  }

  return "http://127.0.0.1:3000";
}

type ApiError = {
  detail?: string;
};

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const apiBase = getApiBase();
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {})
      },
      cache: "no-store"
    });
  } catch {
    throw new Error(`Cannot reach backend at ${apiBase}. Is FastAPI running on port 8000?`);
  }

  if (!response.ok) {
    let message = "Request failed.";
    try {
      const body = (await response.json()) as ApiError;
      message = body.detail ?? message;
    } catch {
      message = response.statusText || message;
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export function buildFileUrl(path: string): string {
  const apiBase = getApiBase();
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  return `${apiBase}${path}`;
}
