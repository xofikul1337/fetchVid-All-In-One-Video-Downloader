import { NextRequest } from "next/server";

const BACKEND_BASE = (process.env.BACKEND_INTERNAL_API_BASE_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade"
]);

type RouteContext = {
  params: {
    path?: string[];
  };
};

function buildBackendUrl(request: NextRequest, context: RouteContext): string {
  const path = context.params.path?.join("/") ?? "";
  const url = new URL(request.url);
  return `${BACKEND_BASE}/api/v1/${path}${url.search}`;
}

function makeProxyHeaders(request: NextRequest): Headers {
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("content-length");
  headers.delete("expect");
  return headers;
}

function makeResponseHeaders(source: Response): Headers {
  const headers = new Headers();
  source.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  return headers;
}

async function proxy(request: NextRequest, context: RouteContext): Promise<Response> {
  const method = request.method.toUpperCase();
  const hasBody = !["GET", "HEAD"].includes(method);
  const backendResponse = await fetch(buildBackendUrl(request, context), {
    method,
    headers: makeProxyHeaders(request),
    body: hasBody ? request.body : undefined,
    duplex: hasBody ? "half" : undefined,
    cache: "no-store"
  } as RequestInit & { duplex?: "half" });

  return new Response(backendResponse.body, {
    status: backendResponse.status,
    statusText: backendResponse.statusText,
    headers: makeResponseHeaders(backendResponse)
  });
}

export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  return proxy(request, context);
}

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return proxy(request, context);
}

export async function PUT(request: NextRequest, context: RouteContext): Promise<Response> {
  return proxy(request, context);
}

export async function DELETE(request: NextRequest, context: RouteContext): Promise<Response> {
  return proxy(request, context);
}
