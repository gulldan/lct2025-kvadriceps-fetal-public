import { watch } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyStaticAssets, ensureCleanDir } from "./shared/fileUtils";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const distDir = join(rootDir, "dist");
const publicDir = join(rootDir, "public");
const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const upstreamOrigin =
  process.env.BFF_DEV_PROXY_ORIGIN ??
  process.env.BFF_API_BASE_URL ??
  "http://localhost:8080";

await ensureCleanDir(distDir);
await copyStaticAssets(publicDir, distDir);

const tailwind = Bun.spawn(
  [
    "bun",
    "x",
    "tailwindcss",
    "-i",
    "./src/styles/index.css",
    "-o",
    "./dist/styles.css",
    "--watch",
  ],
  {
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  },
);

tailwind.exited.then((exitCode) => {
  if (exitCode !== 0 && exitCode !== null) {
    console.error(`Tailwind CSS process exited with code ${exitCode}`);
  }
});

const bundlerEnvDefines = createBundlerEnvDefines([
  "BFF_API_BASE_URL",
]);

const bundler = Bun.spawn(
  [
    "bun",
    "build",
    "./src/main.tsx",
    "--outdir",
    "./dist",
    "--watch",
    "--sourcemap",
    ...bundlerEnvDefines,
  ],
  {
    stdout: "inherit",
    stderr: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "development",
    },
  },
);

let staticWatcher: ReturnType<typeof watch> | undefined;
try {
  staticWatcher = watch(
    publicDir,
    { recursive: true },
    async (_event, filename) => {
      if (!filename) return;
      await copyStaticAssets(publicDir, distDir);
      console.log(`[static] Updated ${filename}`);
    },
  );
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
    throw error;
  }
}

const server = Bun.serve({
  port,
  hostname: "0.0.0.0",
  development: true,
  async fetch(request: Request) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api")) {
      const targetUrl = new URL(url.pathname + url.search, upstreamOrigin);
      try {
        const proxiedRequest = new Request(targetUrl.toString(), request);
        return await fetch(proxiedRequest);
      } catch (error) {
        console.error(`[proxy] ${request.method} ${targetUrl.toString()} failed`, error);
        return new Response("Upstream API is unavailable", { status: 502 });
      }
    }

    const pathname = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    const candidates = [join(distDir, pathname), join(publicDir, pathname)];

    for (const candidate of candidates) {
      const file = Bun.file(candidate);
      if (await file.exists()) {
        return new Response(file);
      }
    }

    const fallback = Bun.file(join(distDir, "index.html"));
    if (await fallback.exists()) {
      return new Response(fallback);
    }

    return new Response("Not Found", { status: 404 });
  },
});

console.log(`Development server running at http://localhost:${server.port}`);

const shutdown = () => {
  tailwind.kill();
  bundler.kill();
  staticWatcher?.close();
  server.stop();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await bundler.exited;

function createBundlerEnvDefines(keys: string[]): string[] {
  return keys
    .map((key) => {
      const value = process.env[key];
      if (!value) {
        return null;
      }
      return `--define:process.env.${key}=${JSON.stringify(value)}`;
    })
    .filter((arg): arg is string => Boolean(arg));
}
