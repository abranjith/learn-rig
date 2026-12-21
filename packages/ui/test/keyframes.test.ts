import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { readUiFile } from "./support/theme-css.ts";

const SRC = join(import.meta.dirname, "..", "src");

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith(".css") ? [path] : [];
  });
}

/** Every `@keyframes` name in the package CSS, with the file that defines it. */
function keyframeNames(files: readonly string[]) {
  return files.flatMap((path) => {
    const css = readUiFile(relative(join(SRC, ".."), path)).replace(/\/\*[\s\S]*?\*\//g, "");
    return [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map(([, name]) => ({
      name: name ?? "",
      file: relative(SRC, path),
    }));
  });
}

function duplicates(entries: readonly { name: string; file: string }[]) {
  const seen = new Map<string, string>();
  const repeated: string[] = [];
  for (const { name, file } of entries) {
    const first = seen.get(name);
    if (first === undefined) seen.set(name, file);
    else repeated.push(`${name} (${first} and ${file})`);
  }
  return repeated;
}

describe("keyframes", () => {
  // A later @keyframes with the same name replaces the earlier one everywhere, silently.
  it("are defined once each across the package CSS", () => {
    const entries = keyframeNames(cssFiles(SRC));
    expect(entries.length).toBeGreaterThan(0);
    expect(duplicates(entries)).toEqual([]);
  });

  it("detects a repeated name", () => {
    expect(
      duplicates([
        { name: "lr-draw", file: "styles.css" },
        { name: "lr-draw", file: "themes/motion.css" },
      ]),
    ).toEqual(["lr-draw (styles.css and themes/motion.css)"]);
  });

  it("keep the connector draw-in on stroke-dashoffset and the XP ring on its own name", () => {
    const css = readUiFile("src/styles.css");
    expect(css).toMatch(/@keyframes lr-draw\s*\{[^}]*stroke-dashoffset/);
    expect(css).toMatch(/\.lr-ring\s*\{[^}]*animation:\s*lr-ring-fill\b/);
  });

  // Plan §8: every animation ends; finite iteration counts only.
  it("never loop forever", () => {
    const looping = cssFiles(SRC).flatMap((path) => {
      const css = readUiFile(relative(join(SRC, ".."), path)).replace(/\/\*[\s\S]*?\*\//g, "");
      return css.includes("infinite") ? [relative(SRC, path)] : [];
    });
    expect(looping).toEqual([]);
  });
});
