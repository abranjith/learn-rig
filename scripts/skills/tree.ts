import { lstat, readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

export async function statIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}
export async function listTree(dir: string) {
  const stat = await statIfPresent(dir);
  if (!stat) return [];
  if (!stat.isDirectory()) throw Error(`Expected a directory without symlinks at ${dir}`);
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      if (!entry.isFile()) throw Error(`Refusing link or special file ${path}`);
      return relative(dir, path).replaceAll("\\", "/");
    })
    .sort();
}
export async function readTree(dir: string) {
  const files = new Map<string, Uint8Array>();
  for (const path of await listTree(dir)) files.set(path, await readFile(join(dir, path)));
  return files;
}
