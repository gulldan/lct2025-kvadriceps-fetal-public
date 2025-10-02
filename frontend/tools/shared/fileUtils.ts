import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";

export async function ensureCleanDir(directory: string) {
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true });
}

export async function copyStaticAssets(source: string, destination: string) {
  try {
    const stats = await stat(source);
    if (!stats.isDirectory()) {
      return;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return;
    }
    throw error;
  }

  await mkdir(destination, { recursive: true });
  const entries = await readdir(source, { withFileTypes: true });

  for (const entry of entries) {
    const sourcePath = join(source, entry.name);
    const destinationPath = join(destination, entry.name);

    if (entry.isDirectory()) {
      await copyStaticAssets(sourcePath, destinationPath);
    } else {
      await Bun.write(destinationPath, Bun.file(sourcePath));
    }
  }
}
