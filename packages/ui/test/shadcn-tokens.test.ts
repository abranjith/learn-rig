import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { readUiFile } from "./support/theme-css.ts";

const SRC = join(import.meta.dirname, "..", "src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

/** shadcn's own token classes: they do not exist here, so Tailwind would drop them silently. */
const SHADCN_ONLY =
  /(?<![\w-])(?:[\w-]+:)*(?:bg|text|border|ring|ring-offset|fill|stroke|outline)-(?:background|foreground|primary-foreground|secondary(?:-foreground)?|muted(?:-foreground)?|popover(?:-foreground)?|card(?:-foreground)?|destructive(?:-foreground)?|input|accent-foreground)(?:\/\d+)?(?![\w-])/g;

const files = sourceFiles(SRC).map((path) => ({
  path: relative(join(SRC, ".."), path).replaceAll("\\", "/"),
  text: readUiFile(relative(join(SRC, ".."), path)),
}));

describe("owned components use learn-rig tokens only", () => {
  it("scans the source tree", () => {
    expect(files.some((file) => file.path === "src/components/button.tsx")).toBe(true);
  });

  it("contains no shadcn-only token classes", () => {
    const hits = files.flatMap((file) =>
      [...file.text.matchAll(SHADCN_ONLY)].map((match) => `${file.path}: ${match[0]}`),
    );
    expect(hits).toEqual([]);
  });

  it("contains no dark: variants (tokens are theme-aware; dark: follows the OS)", () => {
    const hits = files
      .filter((file) => /["'`\s]dark:[a-z[]/.test(file.text))
      .map((file) => file.path);
    expect(hits).toEqual([]);
  });

  it("never renders raw HTML (plan §6)", () => {
    const hits = files
      .filter((file) => file.text.includes("dangerouslySetInnerHTML"))
      .map((file) => file.path);
    expect(hits).toEqual([]);
  });

  it("detects the shadcn names it guards against", () => {
    const sample =
      'className="bg-background text-muted-foreground hover:bg-primary/90 text-primary-fg hover:text-primary-foreground/90 bg-surface"';
    expect([...sample.matchAll(SHADCN_ONLY)].map((match) => match[0])).toEqual([
      "bg-background",
      "text-muted-foreground",
      "hover:text-primary-foreground/90",
    ]);
  });
});
