import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const distRoot = resolve(fileURLToPath(new URL("../dist", import.meta.url)));
const port = Number(process.env.PORT ?? 4173);

function getMime(pathname: string): string | undefined {
  if (pathname.endsWith(".html")) return "text/html; charset=utf-8";
  if (pathname.endsWith(".js")) return "application/javascript; charset=utf-8";
  if (pathname.endsWith(".css")) return "text/css; charset=utf-8";
  if (pathname.endsWith(".svg")) return "image/svg+xml";
  if (pathname.endsWith(".json")) return "application/json; charset=utf-8";
  if (pathname.endsWith(".ico")) return "image/x-icon";
  return undefined;
}

async function tryServe(pathname: string): Promise<Response | null> {
  const resourcePath = pathname === "/" ? "index.html" : pathname.slice(1);

  if (resourcePath.includes("..")) {
    return null;
  }

  const absolutePath = join(distRoot, resourcePath);
  const file = Bun.file(absolutePath);

  try {
    const stream = await file.stream();
    return new Response(stream, {
      headers: {
        "Content-Type": getMime(resourcePath) ?? "application/octet-stream",
      },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function handleRequest(pathname: string): Promise<Response> {
  const exact = await tryServe(pathname);
  if (exact) {
    return exact;
  }

  const fallback = await tryServe("/");
  if (fallback) {
    return fallback;
  }

  return new Response("Not found", { status: 404 });
}

const server = Bun.serve({
  port,
  development: false,
  fetch(request) {
    const url = new URL(request.url);
    return handleRequest(url.pathname);
  },
});

console.log(`Serving ${distRoot} on http://localhost:${server.port}`);
await new Promise(() => {});
