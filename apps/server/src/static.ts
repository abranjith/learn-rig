import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Hono } from "hono";
import { apiPath } from "./security.js";

async function confinedFile(root: string, pathname: string): Promise<string | undefined> {
  if (
    pathname.includes("\\") ||
    pathname.includes("\0") ||
    pathname.split("/").some((part) => part === ".." || part === ".")
  ) {
    return undefined;
  }
  try {
    const resolved = await realpath(join(root, pathname));
    const file = relative(root, resolved);
    if (!file || isAbsolute(file) || file === ".." || file.startsWith(`..${sep}`)) return undefined;
    return (await stat(resolved)).isFile() ? file : undefined;
  } catch {
    return undefined;
  }
}

export function mountStatic(app: Hono, staticDir: string): void {
  app.get("*", async (c, next) => {
    const path = c.req.path;
    if (apiPath(path) || path === "/ws" || path.startsWith("/ws/")) return next();
    const root = await realpath(staticDir).catch(() => undefined);
    if (!root) return next();
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      return next();
    }
    const file = (await confinedFile(root, decoded)) ?? (await confinedFile(root, "index.html"));
    if (!file) return next();
    return serveStatic({ root, path: file })(c, next);
  });
}
