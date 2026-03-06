const API_PROXY_PREFIX = "/api/proxy";

type ApiError = {
  detail?: string;
};

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_PROXY_PREFIX}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {})
      },
      cache: "no-store"
    });
  } catch {
    throw new Error("Cannot reach backend proxy.");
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
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  return `${API_PROXY_PREFIX}${path}`;
}
