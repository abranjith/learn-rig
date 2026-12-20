import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { expect, it } from "vitest";
import { COLOR_TOKEN_NAMES, SCALAR_TOKEN_NAMES } from "../../packages/ui/src/tokens/registry.ts";

const root = "skills/learn-rig-design";
const read = (name: string) => readFileSync(join(root, "references", `${name}.md`), "utf8");
it("matches token names and component inventories in both directions", () => {
  const names = (s: string) => [...s.matchAll(/`([\w.-]+)`/g)].map((m) => m[1]).sort();
  expect(names(read("tokens"))).toEqual([...COLOR_TOKEN_NAMES, ...SCALAR_TOKEN_NAMES].sort());
  expect(names(read("components"))).toEqual(
    ["components", "patterns"]
      .flatMap((dir) => readdirSync(join("packages/ui/src", dir)).filter((n) => n.endsWith(".tsx")))
      .sort(),
  );
});
it("uses theme values and resolves relative references", () => {
  for (const path of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!path.endsWith(".md")) continue;
    const file = join(root, path),
      text = readFileSync(file, "utf8");
    expect(text).not.toMatch(/#[a-f\d]{3,8}\b/i);
    for (const [, link] of text.matchAll(/\]\(([^)#]+)\)/g))
      if (link && !link.includes("://"))
        expect(statSync(resolve(dirname(file), link)).isFile()).toBe(true);
  }
});
