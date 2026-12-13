import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";

const UI = join(import.meta.dirname, "..");

function files(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return files(path, pattern);
    }
    return pattern.test(name) ? [path] : [];
  });
}

const stories = files(join(UI, "stories"), /\.stories\.tsx$/);
const storyByName = new Map(stories.map((path) => [basename(path, ".stories.tsx"), path]));

/** Component and pattern modules; each needs a story file of the same name. */
const modules = ["components", "patterns"].flatMap((folder) => {
  const dir = join(UI, "src", folder);
  try {
    return files(dir, /\.tsx$/).map((path) => ({ folder, name: basename(path, ".tsx") }));
  } catch {
    return [];
  }
});

describe("Storybook coverage", () => {
  it("finds the modules and stories", () => {
    expect(modules.length).toBeGreaterThan(20);
    expect(stories.length).toBeGreaterThan(modules.length - 1);
  });

  it.each(modules.map((module) => [`${module.folder}/${module.name}`, module.name]))(
    "%s has a story file",
    (_label, name) => {
      expect(storyByName.has(name), `missing stories/**/${name}.stories.tsx`).toBe(true);
    },
  );

  it.each(
    stories
      .filter((path) => /[\\/](components|patterns)[\\/]/.test(path))
      .map((path) => [basename(path), path]),
  )("%s exports a Themes story (a11y in every theme)", (_label, path) => {
    expect(readFileSync(path, "utf8")).toMatch(/export const Themes\b/);
  });

  it("every story file has a default meta export", () => {
    for (const path of stories) {
      expect(readFileSync(path, "utf8"), path).toMatch(/export default meta;/);
    }
  });
});
