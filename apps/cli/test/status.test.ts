import { cp, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { z } from "zod";
import { rig, tempDir } from "./helpers/io.js";

const fixture = fileURLToPath(new URL("../../../fixtures/rigs/aws-mini/", import.meta.url));

it("prints ASCII coverage, phase progress, totals and flag availability", async () => {
  const { code, out } = await rig(["status", fixture]);
  expect(code).toBe(0);
  expect(out).toContain("[~] l1-networking  Working knowledge of networking  1/2");
  expect(out).toContain("next: l1-networking");
  expect(out).toMatch(/networking-overview \[overview\]/);
  expect(out).toContain("L0  5/5 (1 reviewed)");
  expect(out).toContain("[~] networking-bosses  Networking reviews  0/1");
  expect(out).toContain("cards 1/2 (0 rows without id)");
  expect(out).toMatch(/networking-boss \[boss\]\s+1\/4/);
  expect(out).toContain("learner flags are not available yet");
  expect(out).not.toMatch(/[✓◐◇♛]/);
});

it("filters coverage in JSON and refuses unknown tracks", async () => {
  const schema = z.object({
    rig: z.object({ id: z.literal("aws-mini") }),
    coverage: z.object({ tracks: z.array(z.object({ id: z.string() })) }),
    phases: z.array(z.object({ id: z.string(), state: z.string() })),
    next: z.string().nullable(),
    flags: z.object({ available: z.literal(false) }),
    diagnostics: z.object({ errors: z.literal(0), warnings: z.literal(0) }),
  });
  const result = await rig(["status", fixture, "--track", "compute", "--json"]);
  expect(result.code).toBe(0);
  expect(schema.parse(JSON.parse(result.out)).coverage.tracks).toEqual([{ id: "compute" }]);
  expect(await rig(["status", fixture, "--track", "wrong"])).toMatchObject({
    code: 2,
    err: expect.stringContaining("unknown track"),
  });
});

it("looks up a library id without initializing the home", async () => {
  const homedir = tempDir();
  const library = tempDir();
  await cp(fixture, join(library, "aws-mini"), { recursive: true });
  const result = await rig(["status", "aws-mini"], {
    homedir,
    env: { LEARN_RIG_LIBRARY: library },
  });
  expect(result).toMatchObject({ code: 0, out: expect.stringContaining("next: l1-networking") });
  expect(await readdir(homedir)).toEqual([]);
});

it("reports working-tree errors and proposed curricula without changing files", async () => {
  const folder = tempDir();
  await cp(fixture, folder, { recursive: true });
  const layer = join(folder, "nodes", "vpc-basics", "L0.md");
  const modified = (await readFile(layer, "utf8")).replace("status: draft", "status: broken");
  await writeFile(layer, modified);
  const homedir = tempDir();
  await rig(["config", "get", "library"], { homedir });
  const snapshot = () => readdir(homedir, { recursive: true });
  const before = await snapshot();
  const broken = await rig(["status", folder], { homedir });
  expect(broken).toMatchObject({
    code: 0,
    out: expect.stringContaining("1 error: run rig validate"),
  });
  expect(broken.out).toContain("Coverage");
  expect(await readFile(layer, "utf8")).toBe(modified);
  expect(await snapshot()).toEqual(before);
  const curriculum = join(folder, "curriculum.yaml");
  await writeFile(
    curriculum,
    (await readFile(curriculum, "utf8")).replace("status: approved", "status: proposed"),
  );
  const proposed = await rig(["status", folder]);
  expect(proposed).toMatchObject({
    code: 0,
    out: expect.stringContaining("approve the topic list first"),
  });
  expect(proposed.out).not.toContain("\nCoverage\n");
});
