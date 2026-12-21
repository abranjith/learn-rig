import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { execa } from "execa";
import { plainLinks, readTokens, themePage, type VisualTheme } from "./themes.ts";

/**
 * `pnpm visuals:render` writes the shell's static visual-explainer pages; `pnpm visuals:check`
 * re-renders them and fails when the committed files differ. Both validate strictly and render
 * twice with the vendored skill's own CLIs, so output is deterministic (plan §9).
 */
const ROOT = new URL("../../", import.meta.url);
const SKILL = new URL("skills/visual-explainer/", ROOT);
const VISUALS = ["how-it-works"] as const;
const THEMES: readonly VisualTheme[] = ["light", "dark"];

const { values } = parseArgs({ options: { check: { type: "boolean" } } });
const node = (args: string[]) => execa("node", args, { cwd: SKILL, stdio: "inherit" });

async function renderOnce(scene: string, out: string) {
  await node(["scripts/render.mjs", scene, "--out", out]);
  return readFile(out, "utf8");
}

const tokens = Object.fromEntries(
  await Promise.all(
    THEMES.map(async (theme) => [
      theme,
      readTokens(await readFile(new URL(`packages/ui/src/themes/${theme}.css`, ROOT), "utf8")),
    ]),
  ),
) as Record<VisualTheme, Map<string, string>>;

const stale: string[] = [];
const temp = await mkdtemp(join(tmpdir(), "lr-visuals-"));
try {
  for (const name of VISUALS) {
    const scene = new URL(`apps/web/visuals/${name}/scene.mjs`, ROOT).pathname.replace(
      /^\/([A-Za-z]:)/,
      "$1",
    );
    await node(["scripts/validate.mjs", scene, "--strict"]);
    const first = await renderOnce(scene, join(temp, `${name}-a.html`));
    if (first !== (await renderOnce(scene, join(temp, `${name}-b.html`))))
      throw new Error(`${name}: two renders differ`);
    for (const theme of THEMES) {
      const page = themePage(plainLinks(first), theme, tokens[theme]);
      const target = new URL(`apps/web/public/visuals/${name}/${theme}.html`, ROOT);
      if (values.check) {
        const committed = await readFile(target, "utf8").catch(() => "");
        if (committed !== page) stale.push(`apps/web/public/visuals/${name}/${theme}.html`);
      } else await writeFile(target, page, "utf8");
    }
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
if (stale.length) {
  console.error(`Out of date (run pnpm visuals:render):\n  ${stale.join("\n  ")}`);
  process.exitCode = 1;
} else console.log(values.check ? "Visuals match their scenes." : "Rendered visuals.");
