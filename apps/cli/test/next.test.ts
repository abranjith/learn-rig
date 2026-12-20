// @module-tag git
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseJobLog } from "@learn-rig/contract";
import { createScriptedAdapter } from "@learn-rig/runner";
import { describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { scenario } from "../../../packages/runner/test/helpers/scenario.js";
import { type GitRig, gitRig, looseRig } from "./helpers/git-rig.js";
import { rig, tempDir } from "./helpers/io.js";

function writeAuthorOutput(
  workspace: string,
  options: { level?: string; cite?: string; bridge?: string; analogy?: boolean },
) {
  const out = join(workspace, "out");
  mkdirSync(out, { recursive: true });
  const { level = "L0", cite, bridge, analogy } = options;
  const question = (number: number, tests: string) => ({
    id: `q-script-${number}`,
    tests,
    payload: {
      prompt: `What does result ${number} show?`,
      options: [
        { id: "a", text: "Repeat" },
        { id: "b", text: "Wait" },
      ],
      answer: ["a"],
      explanation: "Repeating confirms the result.",
    },
  });
  if (level !== "bridge") {
    const beats = [1, 2, 3].map((i) =>
      [
        `::::beat{#b${i}${cite === undefined ? "" : ` cite="${cite}"`}}`,
        `The observation from step ${i} can be checked again.`,
        "",
        ...(analogy && i === 1
          ? [
              ':::analogy{familiar="A steady rhythm" concept="Repeated steps"}',
              "Keep the spacing even so each step has time.",
              "::breaks[A trial can stop early.]",
              ":::",
            ]
          : []),
        "::::",
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(out, `${level}.md`),
      [
        "::::hunch",
        "What would happen if the first step were repeated?",
        "",
        ":::reveal",
        "The result would be easier to check.",
        ":::",
        "::::",
        "",
        ...beats,
      ].join("\n"),
    );
    writeFileSync(
      join(out, "questions.yaml"),
      stringify({ items: [1, 2, 3, 4].map((i) => question(i, "b1")) }),
    );
  }
  if (bridge !== undefined) {
    writeFileSync(
      join(out, "bridge-questions.yaml"),
      stringify({ items: [{ ...question(5, "m1"), bridge }] }),
    );
    if (level === "bridge") {
      mkdirSync(join(out, "bridges"));
      writeFileSync(
        join(out, "bridges", `${bridge}.md`),
        ':::mapping\n::map[A repeatable step.]{#m1 from="Known" to="New"}\n:::\n\n:::breaks\nThe result can differ.\n:::\n',
      );
    }
  }
  writeFileSync(join(workspace, "sources.json"), "[]");
}

function updateManifest(repo: GitRig, update: (manifest: Record<string, unknown>) => void): void {
  const path = join(repo.rigDir, "rig.yaml");
  const manifest = parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  update(manifest);
  writeFileSync(path, stringify(manifest));
}

function jobArgs(homedir: string, op = "author") {
  const folder = join(homedir, "learn-rig", "jobs");
  return readdirSync(folder)
    .filter((name) => name.endsWith(".jsonl"))
    .flatMap((name) =>
      parseJobLog(readFileSync(join(folder, name), "utf8")).events.flatMap((event) =>
        event.type === "job_start" && event.op === op ? [event.args] : [],
      ),
    );
}

describe("rig next", { timeout: 90_000 }, () => {
  it("runs author and assess phases from HEAD", async () => {
    const repo = await gitRig("aws-mini");
    const homedir = tempDir();
    const adapter = createScriptedAdapter({
      script: ({ profile, op }) => {
        if (op === "assess")
          return [
            {
              type: "structured_output",
              value: {
                scenarios: [
                  scenario("one", "First design"),
                  scenario("two", "Second design"),
                  scenario("three", "Third design"),
                ],
              },
            },
          ];
        writeAuthorOutput(profile.workspace, { level: "L1", cite: "s1", bridge: "azure" });
        return [];
      },
    });
    const io = { homedir, env: repo.env, services: { adapter } };
    expect((await rig(["sources", "add", "aws-docs", "--mcp-command", "unused"], io)).code).toBe(0);
    const head = await repo.git("rev-parse", "HEAD");
    const preview = await rig(["next", repo.rigDir, "--dry-run"], io);
    expect(preview).toMatchObject({ code: 0, out: expect.stringContaining("phase l1-networking") });
    expect(preview.out).toContain("at most $2.00 at $2.00 per task");
    expect(await repo.git("rev-parse", "HEAD")).toBe(head);
    expect(adapter.calls).toHaveLength(0);
    const ran = await rig(["next", repo.rigDir, "--limit", "1"], io);
    expect(ran).toMatchObject({ code: 0, out: expect.stringContaining("next: networking-bosses") });
    expect(ran.out).toContain("(2/2) - done");
    expect(jobArgs(homedir)).toEqual([
      expect.objectContaining({
        level: "L1",
        tracks: ["networking"],
        phase: "l1-networking",
        limit: 1,
      }),
    ]);
    const beforeAssess = await repo.git("rev-parse", "HEAD");
    expect(await rig(["next", repo.rigDir, "--dry-run"], io)).toMatchObject({
      code: 0,
      out: expect.stringContaining("phase networking-bosses"),
    });
    expect(await repo.git("rev-parse", "HEAD")).toBe(beforeAssess);
    expect(await rig(["next", repo.rigDir], io)).toMatchObject({
      code: 0,
      out: expect.stringContaining("every phase is done"),
    });
    expect(jobArgs(homedir, "assess")).toEqual([
      { what: "scenarios", tracks: ["networking"], phase: "networking-bosses" },
    ]);
  });

  it("resumes a phase from committed coverage after a usage stop", async () => {
    const repo = await gitRig();
    const homedir = tempDir();
    for (const node of ["side-breathing", "exhale-underwater"]) {
      for (const file of ["L0.md", "practice.yaml"]) rmSync(join(repo.rigDir, "nodes", node, file));
    }
    await repo.git("commit", "-qam", "leave two lessons unwritten");
    let runs = 0;
    const adapter = createScriptedAdapter({
      script: ({ profile }) => {
        runs += 1;
        if (runs === 2)
          return [{ type: "error", code: "usage_limited", message: "try later", retryable: false }];
        writeAuthorOutput(profile.workspace, { analogy: true });
        return [];
      },
    });
    const io = { homedir, env: repo.env, services: { adapter } };
    expect((await rig(["sources", "add", "coaching-notes", "--local", tempDir()], io)).code).toBe(
      0,
    );
    expect(await rig(["next", repo.rigDir, "--concurrency", "1"], io)).toMatchObject({
      code: 1,
      out: expect.stringContaining("(2/3) - partial"),
    });
    expect(await rig(["next", repo.rigDir], io)).toMatchObject({
      code: 0,
      out: expect.stringContaining("every phase is done"),
    });
    expect(adapter.calls).toHaveLength(3);
    expect(adapter.calls[2]?.profile.workspace).toContain("author-side-breathing-l0");
  });

  it("runs a bridge phase queued by bridge add", async () => {
    const repo = await gitRig();
    const homedir = tempDir();
    const adapter = createScriptedAdapter({
      script: ({ profile }) => {
        writeAuthorOutput(profile.workspace, { level: "bridge", bridge: "familiar" });
        return [];
      },
    });
    const io = { homedir, env: repo.env, services: { adapter } };
    expect((await rig(["sources", "add", "coaching-notes", "--local", tempDir()], io)).code).toBe(
      0,
    );
    expect(
      (await rig(["bridge", "add", repo.rigDir, "familiar", "--label", "Familiar skills"], io))
        .code,
    ).toBe(0);
    expect(await rig(["next", repo.rigDir], io)).toMatchObject({
      code: 0,
      out: expect.stringContaining("phase bridge-familiar-l0"),
    });
    expect(jobArgs(homedir)).toEqual([
      expect.objectContaining({ phase: "bridge-familiar-l0", bridgesOnly: true }),
    ]);
    expect(adapter.calls).toHaveLength(2);
  });

  it("handles missing levels and empty plans, and reads the plan from HEAD", async () => {
    const repo = await gitRig();
    updateManifest(repo, (manifest) => {
      manifest.phases = [{ id: "broken", title: "Broken", op: "author" }];
    });
    await repo.git("commit", "-qam", "misconfigured phase");
    updateManifest(repo, (manifest) => {
      manifest.phases = [];
    });
    const io = { env: repo.env };
    expect(await rig(["next", repo.rigDir], io)).toMatchObject({
      code: 2,
      err: expect.stringContaining('phase "broken" names no level'),
    });
    await repo.git("commit", "-qam", "clear the plan");
    expect(await rig(["next", repo.rigDir], io)).toMatchObject({
      code: 0,
      out: expect.stringContaining("every phase is done"),
    });
    const path = join(repo.rigDir, "curriculum.yaml");
    writeFileSync(path, readFileSync(path, "utf8").replace("status: approved", "status: proposed"));
    await repo.git("commit", "-qam", "propose changes");
    expect(await rig(["next", repo.rigDir], io)).toMatchObject({
      code: 3,
      err: expect.stringContaining("not approved"),
    });
  });

  it("requires git consent and avoids a repository write during a dry run", async () => {
    const repo = looseRig();
    const io = { env: repo.env };
    expect(await rig(["next", repo.rigDir], io)).toMatchObject({
      code: 3,
      err: expect.stringContaining("--git-init"),
    });
    expect(await rig(["next", repo.rigDir, "--git-init", "--dry-run"], io)).toMatchObject({
      code: 0,
      out: expect.stringContaining("would run git init"),
    });
    expect(readdirSync(repo.rigDir)).not.toContain(".git");
  });
});
