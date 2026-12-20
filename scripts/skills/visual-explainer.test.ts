import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execa } from "execa";
import { expect, it } from "vitest";

it("validates and deterministically renders the offline UDP example", async () => {
  const cwd = new URL("../../skills/visual-explainer/", import.meta.url);
  const scene = "examples/udp/scene.mjs";
  const out = await mkdtemp(join(tmpdir(), "lr-render-"));
  try {
    const run = async (...args: string[]) =>
      expect((await execa("node", args, { cwd })).exitCode).toBe(0);
    await run("scripts/validate.mjs", scene, "--strict");
    const render = async (name: string) => {
      const path = join(out, name);
      await run("scripts/render.mjs", scene, "--out", path);
      return readFile(path);
    };
    const first = await render("a.html");
    expect(first.equals(await render("b.html"))).toBe(true);
    const html = first.toString();
    expect(html).not.toMatch(
      /\bsrc\s*=\s*["']https?:|<(?:link|script)\b[^>]*\bhref\s*=\s*["']https?:|@import|url\(\s*["']?https?:/i,
    );
    const { meta } = await import(new URL(scene, cwd).href);
    expect(html).toContain(meta.title);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}, 60000);
