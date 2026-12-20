// @module-tag git
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseJobLog } from "@learn-rig/contract";
import type { DeterministicOpDefinition, JobResult } from "@learn-rig/runner";
import type { Command } from "commander";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defaultRegistrars } from "../src/commands/index.js";
import { type CliIo, run } from "../src/main.js";
import { addOpOptions, jobOptionsFrom, type OpFlags, runOpCommand } from "../src/op-command.js";
import { gitRig } from "./helpers/git-rig.js";
import { captureIo, tempDir } from "./helpers/io.js";

/** A deterministic test op: appends a comment to curriculum.yaml (or breaks it with --break). */
const touchOp: DeterministicOpDefinition<{ break: boolean }> = {
  name: "touch",
  version: "1.0.0",
  mode: "deterministic",
  argsSchema: z.strictObject({ break: z.boolean() }),
  requiresApproved: false,
  async planTasks() {
    return [{ id: "touch", scope: "rig", nodes: [] }];
  },
  async apply(ctx) {
    const text = (await ctx.readHead("curriculum.yaml")) ?? "";
    return {
      writes: { "curriculum.yaml": ctx.args.break ? "tracks: [\n" : `${text}# touched\n` },
      message: "touch the curriculum",
    };
  },
  async describeDryRun() {
    return ["would append a comment to curriculum.yaml"];
  },
};

function registerTouch(program: Command, io: CliIo): void {
  addOpOptions(program.command("touch").argument("<rig>").option("--break"), {
    agent: false,
  }).action(async (rigArg: string, flags: OpFlags & { break?: boolean }) => {
    await runOpCommand(io, touchOp, rigArg, { break: flags.break === true }, flags);
  });
}

async function touch(
  args: string[],
  env: Record<string, string>,
  homedir = tempDir("learn-rig-home-"),
) {
  const io = captureIo({ env: { ...env, LEARN_RIG_HOME: join(homedir, "learn-rig") }, homedir });
  const code = await run(["touch", ...args], io, [...defaultRegistrars, registerTouch]);
  return { code, out: io.out(), err: io.err(), home: join(homedir, "learn-rig") };
}

describe("op commands", { timeout: 60_000 }, () => {
  it("runs, prints progress and a summary, and commits", async () => {
    const rig = await gitRig();
    const result = await touch([rig.rigDir], rig.env);
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/touch 1\.0\.0 on swimming-mini \(job [0-9A-Z]{26}\)/);
    expect(result.out).toMatch(/touch: committed [0-9a-f]{7}/);
    expect(result.out).toMatch(/succeeded: 1 commit \(job/);
    expect(result.out).toContain("Undo it with: rig revert");
    expect(await rig.git("log", "-1", "--format=%B")).toContain("Rig-Op: touch");
  });

  it("--json prints a valid JobResult", async () => {
    const rig = await gitRig();
    const result = await touch([rig.rigDir, "--json"], rig.env);
    const parsed = JSON.parse(result.out) as JobResult;
    expect(parsed).toMatchObject({ op: "touch", status: "succeeded", exitCode: 0, commits: 1 });
    expect(parsed.tasks[0]?.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(parsed.rig).toMatchObject({
      id: "swimming-mini",
      uuid: "961bdf88-39d4-47ad-939b-e842f6cd7125",
    });
  });

  it("--job-id sets the job id and origin shell", async () => {
    const rig = await gitRig();
    const jobId = "01JFABCDEFGHJKMNPQRSTVWXYZ";
    const result = await touch([rig.rigDir, "--job-id", jobId, "--json"], rig.env);
    expect(result.code).toBe(0);
    const log = parseJobLog(readFileSync(join(result.home, "jobs", `${jobId}.jsonl`), "utf8"));
    expect(log.events[0]).toMatchObject({ type: "job_start", jobId, origin: "shell" });
  });

  it("an invalid --job-id exits 2", async () => {
    const rig = await gitRig();
    const result = await touch([rig.rigDir, "--job-id", "nope"], rig.env);
    expect(result.code).toBe(2);
    expect(result.err).toContain("not a valid job id");
  });

  it("--dry-run writes nothing", async () => {
    const rig = await gitRig();
    const head = await rig.git("rev-parse", "HEAD");
    const result = await touch([rig.rigDir, "--dry-run"], rig.env);
    expect(result.code).toBe(0);
    expect(result.out).toContain("dry run: touch 1.0.0 on swimming-mini");
    expect(result.out).toContain("note: would append a comment to curriculum.yaml");
    expect(result.out).toContain("no problems: a real run would start");
    expect(await rig.git("rev-parse", "HEAD")).toBe(head);
    expect((await rig.git("status", "--porcelain")).trim()).toBe("");
    expect(readdirSync(join(result.home, "jobs"))).toEqual([]);
    expect(readdirSync(join(result.home, "locks"))).toEqual([]);
  });

  it("a failed task exits 1 and leaves the rig unchanged", async () => {
    const rig = await gitRig();
    const head = await rig.git("rev-parse", "HEAD");
    const result = await touch([rig.rigDir, "--break"], rig.env);
    expect(result.code).toBe(1);
    expect(result.out).toContain("touch: failed:");
    expect(await rig.git("rev-parse", "HEAD")).toBe(head);
    expect((await rig.git("status", "--porcelain")).trim()).toBe("");
  });

  it("a dirty rig exits 3, and the dry run says so too", async () => {
    const rig = await gitRig();
    writeFileSync(join(rig.rigDir, "draft.md"), "x");
    const real = await touch([rig.rigDir], rig.env);
    expect(real.code).toBe(3);
    expect(real.err).toMatch(/uncommitted|changes/);
    const dry = await touch([rig.rigDir, "--dry-run", "--json"], rig.env);
    expect(dry.code).toBe(3);
    expect(JSON.parse(dry.out)).toMatchObject({ exitCode: 3 });
  });

  it("an unknown rig id exits 2", async () => {
    const rig = await gitRig();
    const result = await touch(["no-such-rig"], rig.env);
    expect(result.code).toBe(2);
    expect(existsSync(rig.rigDir)).toBe(true);
  });
});

describe("jobOptionsFrom", () => {
  it("parses the numeric flags and marks shell jobs", () => {
    expect(jobOptionsFrom({ concurrency: "3", maxBudgetUsd: "0.5", model: "m" })).toEqual({
      origin: "cli",
      concurrency: 3,
      maxBudgetUsd: 0.5,
      model: "m",
    });
    expect(jobOptionsFrom({ jobId: "01JFABCDEFGHJKMNPQRSTVWXYZ" })).toEqual({
      origin: "shell",
      jobId: "01JFABCDEFGHJKMNPQRSTVWXYZ",
    });
  });

  it.each([
    [{ concurrency: "abc" }, /--concurrency expects a whole number/],
    [{ concurrency: "1.5" }, /whole number/],
    [{ maxBudgetUsd: "" }, /--max-budget-usd expects a number/],
    [{ maxBudgetUsd: "lots" }, /a number/],
  ] as const)("refuses %j", (flags, message) => {
    expect(() => jobOptionsFrom(flags)).toThrow(message);
  });
});

describe("addOpOptions", () => {
  it("adds agent flags only for agent ops and hides the job id flag", async () => {
    const { Command } = await import("commander");
    const agent = addOpOptions(new Command("a"), { agent: true });
    const plain = addOpOptions(new Command("p"), { agent: false });
    const names = (cmd: Command) => cmd.options.map((option) => option.long);
    expect(names(agent)).toEqual([
      "--json",
      "--dry-run",
      "--model",
      "--concurrency",
      "--max-budget-usd",
      "--git-init",
      "--no-git-init",
      "--job-id",
    ]);
    expect(names(plain)).toEqual([
      "--json",
      "--dry-run",
      "--git-init",
      "--no-git-init",
      "--job-id",
    ]);
    expect(agent.helpInformation()).not.toContain("--job-id");
  });
});
