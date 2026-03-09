import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

// Node fetch can transparently decompress upstream bodies. If we forward the
// original encoding/length headers unchanged, the browser can reject the
// proxied response with ERR_CONTENT_DECODING_FAILED.
const STRIP_RESPONSE_HEADERS = new Set(["content-encoding", "content-length"]);

function resolveBackendBaseUrl(): string {
  const configured = process.env.BACKEND_API_BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  return "http://127.0.0.1:8000";
}

function buildUpstreamUrl(request: NextRequest, pathParts: string[]): string {
  const base = resolveBackendBaseUrl();
  const upstream = new URL(`${base}/${pathParts.join("/")}`);
  request.nextUrl.searchParams.forEach((value, key) => {
    upstream.searchParams.append(key, value);
  });
  return upstream.toString();
}

async function proxyRequest(request: NextRequest, pathParts: string[]): Promise<Response> {
  if (!pathParts.length) {
    return new Response(JSON.stringify({ detail: "Missing proxy path." }), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    });
  }

  const upstreamUrl = buildUpstreamUrl(request, pathParts);
  const upstreamHeaders = new Headers();

  const forwardHeaders = [
    "accept",
    "content-type",
    "range",
    "if-none-match",
    "if-modified-since",
    "cache-control"
  ];
  forwardHeaders.forEach((name) => {
    const value = request.headers.get(name);
    if (value) {
      upstreamHeaders.set(name, value);
    }
  });

  const apiKey = process.env.BACKEND_API_KEY?.trim();
  if (apiKey) {
    upstreamHeaders.set("x-api-key", apiKey);
  }

  const method = request.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const body = hasBody ? await request.arrayBuffer() : undefined;

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(upstreamUrl, {
      method,
      headers: upstreamHeaders,
      body,
      redirect: "follow",
      cache: "no-store"
    });
  } catch {
    return new Response(JSON.stringify({ detail: "Backend unavailable." }), {
      status: 502,
      headers: { "Content-Type": "application/json" }
    });
  }

  const responseHeaders = new Headers();
  upstreamResponse.headers.forEach((value, key) => {
    const normalizedKey = key.toLowerCase();
    if (!HOP_BY_HOP_HEADERS.has(normalizedKey) && !STRIP_RESPONSE_HEADERS.has(normalizedKey)) {
      responseHeaders.set(key, value);
    }
  });

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders
  });
}

type RouteContext = {
  params: {
    path: string[];
  };
};

export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  return proxyRequest(request, context.params.path);
}

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return proxyRequest(request, context.params.path);
}

export async function PUT(request: NextRequest, context: RouteContext): Promise<Response> {
  return proxyRequest(request, context.params.path);
}

export async function PATCH(request: NextRequest, context: RouteContext): Promise<Response> {
  return proxyRequest(request, context.params.path);
}

export async function DELETE(request: NextRequest, context: RouteContext): Promise<Response> {
  return proxyRequest(request, context.params.path);
}
