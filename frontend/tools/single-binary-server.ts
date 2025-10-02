import { Buffer } from "node:buffer";
import { assets } from "../dist/staticAssets";

const port = Number(process.env.PORT ?? 4173);
const rawApiBase = process.env.BFF_API_BASE_URL ?? process.env.BFF_PROXY_TARGET ?? null;
const apiBase = rawApiBase ? normalizeBaseUrl(rawApiBase) : null;

if (apiBase) {
  console.log(`[proxy] Forwarding /api requests to ${apiBase}`);
} else {
  console.warn("[proxy] BFF_API_BASE_URL is not set. /api requests will return 502 errors.");
}

function getMime(pathname: string): string | undefined {
  if (pathname.endsWith(".html")) return "text/html; charset=utf-8";
  if (pathname.endsWith(".js")) return "application/javascript; charset=utf-8";
  if (pathname.endsWith(".css")) return "text/css; charset=utf-8";
  if (pathname.endsWith(".svg")) return "image/svg+xml";
  if (pathname.endsWith(".json")) return "application/json; charset=utf-8";
  if (pathname.endsWith(".ico")) return "image/x-icon";
  return undefined;
}

function findAsset(pathname: string): Response {
  const normalized = pathname === "/" ? "index.html" : pathname.replace(/^\//, "");
  const safe = normalized.includes("..") ? "index.html" : normalized;

  const candidate = assets.get(safe) ?? assets.get("index.html");
  if (!candidate) {
    return new Response("Not found", { status: 404 });
  }

  const body = Buffer.from(candidate, "base64");
  return new Response(body, {
    headers: {
      "Content-Type": getMime(safe) ?? "application/octet-stream",
    },
  });
}

function normalizeBaseUrl(value: string): string | null {
  const candidate = value.trim();
  if (!candidate) {
    return null;
  }

  const coerced = coerceUrl(candidate);
  try {
    const url = new URL(coerced);
    return url.toString().replace(/\/+$|$/, "");
  } catch (error) {
    console.warn(`[proxy] Failed to parse API base URL: ${value}`, error);
    return null;
  }
}

function coerceUrl(value: string): string {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) {
    return value;
  }
  if (value.startsWith("//")) {
    return `http:${value}`;
  }
  return `http://${value}`;
}

function buildTargetUrl(requestUrl: URL): URL | null {
  if (!apiBase) {
    return null;
  }

  const base = apiBase.endsWith("/") ? apiBase : `${apiBase}/`;
  const pathname = requestUrl.pathname.replace(/^\/api\/?/, "");
  const target = new URL(pathname, base);
  target.search = requestUrl.search;
  return target;
}

const server = Bun.serve({
  port,
  development: false,
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api")) {
      const targetUrl = buildTargetUrl(url);
      if (!targetUrl) {
        return new Response("API proxy is not configured", { status: 502 });
      }

      try {
        const proxiedRequest = new Request(targetUrl, request);
        const response = await fetch(proxiedRequest);
        return response;
      } catch (error) {
        console.error(`[proxy] ${request.method} ${targetUrl.toString()} failed`, error);
        return new Response("Upstream API is unavailable", { status: 502 });
      }
    }

    return findAsset(url.pathname);
  },
});

console.log(`Serving embedded assets on http://localhost:${server.port}`);
