// @module-tag git
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { jobChangesSchema } from "@learn-rig/contract";
import { execa } from "execa";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { readJobChanges } from "../src/git/changes.js";
import { JobRunner } from "../src/jobs/runner.js";
import { fixture, headers, token } from "./helpers/fixture.js";
import { fakePty } from "./helpers/pty.js";

const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const at = "2026-12-16T00:00:00.000Z";
let context: Awaited<ReturnType<typeof fixture>>;
let rig: ReturnType<typeof context.cache.resolve>;
let path: string;

beforeEach(async () => {
  context = await fixture();
  rig = context.cache.resolve("aws-mini");
  if (!rig.path) throw new Error("Expected fixture rig path");
  path = rig.path;
});
afterEach(async () => context.close());

async function git(cwd: string, ...args: string[]) {
  return (
    await execa("git", args, {
      cwd,
      env: {
        GIT_CONFIG_GLOBAL: join(context.folder, "unused-gitconfig"),
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "Test",
        GIT_AUTHOR_EMAIL: "test@example.invalid",
        GIT_COMMITTER_NAME: "Test",
        GIT_COMMITTER_EMAIL: "test@example.invalid",
      },
    })
  ).stdout;
}

async function commit(cwd: string, subject: string) {
  await git(cwd, "add", ".");
  await git(cwd, "commit", "-m", subject);
  return git(cwd, "rev-parse", "HEAD");
}

function recorded(sha: string, seq = 1) {
  return { sha, seq, committedAt: Date.parse(at), scope: "node:example" };
}

it("omits unrelated paths from a parent repository and orders commits by sequence", async () => {
  const parent = context.home.library.path;
  await git(parent, "init", "-b", "main");
  await commit(parent, "Initial rig");
  await writeFile(join(path, "a.txt"), "first\n");
  await writeFile(join(parent, "other.txt"), "unrelated\n");
  const first = await commit(parent, "First job task");
  await writeFile(join(parent, "other.txt"), "separate commit\n");
  await commit(parent, "Unrelated");
  await writeFile(join(path, "a.txt"), "second\n");
  const second = await commit(parent, "Second job task");
  const result = await readJobChanges({
    rigPath: path,
    commits: [recorded(second, 2), recorded(first)],
  });
  expect(result.commits.map(({ sha, files }) => [sha, files.map(({ path }) => path)])).toEqual([
    [first, ["a.txt"]],
    [second, ["a.txt"]],
  ]);
  expect(result.totals).toEqual({ commits: 2, files: 2, additions: 2, deletions: 1 });
});

it("handles missing commits, off-branch commits and capped patches", async () => {
  await git(path, "init", "-b", "main");
  await commit(path, "Initial rig");
  await git(path, "switch", "-c", "other");
  await writeFile(join(path, "big.txt"), "large diff row\n".repeat(500));
  const other = await commit(path, "Other branch");
  await git(path, "switch", "main");
  const { commits } = await readJobChanges({
    rigPath: path,
    commits: [recorded(other), recorded("f".repeat(40), 2)],
    limits: { maxBuffer: 200 },
  });
  expect(commits).toMatchObject([
    {
      state: "present",
      onBranch: false,
      truncated: true,
      files: [{ path: "big.txt", change: "added", truncated: true, additions: 500, hunks: [] }],
    },
    { state: "missing", onBranch: false, files: [] },
  ]);
});

it("reads configured diff-driver paths without invoking external diff or textconv", async () => {
  await git(path, "init", "-b", "main");
  await git(path, "config", "diff.external", "unavailable-external-diff-command");
  await git(path, "config", "diff.sample.textconv", "unavailable-textconv-command");
  await writeFile(join(path, ".gitattributes"), "*.txt diff=sample\n");
  await writeFile(join(path, "sample.txt"), "before\n");
  await commit(path, "Initial rig");
  await writeFile(join(path, "sample.txt"), "after\n");
  const sha = await commit(path, "Review");
  const result = await readJobChanges({ rigPath: path, commits: [recorded(sha)] });
  expect(result.commits[0]?.files[0]?.hunks[0]?.lines).toEqual([
    { kind: "del", text: "before" },
    { kind: "add", text: "after" },
  ]);
});

it("authenticates, reconciles CLI logs, and reports unavailable rigs and repositories", async () => {
  await git(path, "init", "-b", "main");
  await commit(path, "Initial rig");
  await writeFile(join(path, "new.txt"), "new\n");
  const sha = await commit(path, "Review");
  const jobs = new JobRunner({
    db: context.db,
    home: context.home,
    clock: context.clock,
    pty: fakePty().pty,
    rigCommand: { file: process.execPath, args: [] },
    newJobId: () => id,
    findRig: (uuid) => context.cache.rows.find((row) => row.uuid === uuid),
    refresh: async () => {},
    logger: { debug() {}, warn() {}, error() {} },
  });
  const app = createApp({
    port: 7317,
    token,
    jobs,
    services: { ...context, reconcile: () => jobs.reconcile() },
  });
  const changes = `/api/jobs/${id}/changes`;
  expect((await app.request(changes, { headers })).status).toBe(404);
  const emptyId = "01ARZ3NDEKTSV4RRFFQ69G5FAW";
  await mkdir(context.home.layout.jobs, { recursive: true });
  for (const [jobId, events] of [
    [
      id,
      [{ type: "commit", sha, scope: "test", taskId: "task", committedAt: at, paths: ["new.txt"] }],
    ],
    [emptyId, []],
  ] as const) {
    const log = [
      {
        type: "job_start",
        op: "review",
        opVersion: "1",
        origin: "cli",
        rig: { uuid: rig.uuid, path },
        args: {},
        concurrency: 1,
      },
      ...events,
      { type: "job_end", status: "succeeded", exitCode: 0, commits: events.length, costUsd: 0 },
    ];
    await writeFile(
      join(context.home.layout.jobs, `${jobId}.jsonl`),
      `${log.map((event, seq) => JSON.stringify({ v: 1, jobId, seq, at, ...event })).join("\n")}\n`,
    );
  }
  expect((await app.request(changes, { headers: { host: headers.host } })).status).toBe(401);
  const result = await app.request(changes, { headers });
  expect(result.status).toBe(200);
  expect(jobChangesSchema.parse(await result.json()).commits[0]?.sha).toBe(sha);
  const empty = await app.request(`/api/jobs/${emptyId}/changes`, { headers });
  expect(jobChangesSchema.parse(await empty.json()).commits).toEqual([]);
  await rm(join(path, ".git"), { recursive: true, force: true });
  const noGit = await app.request(changes, { headers });
  expect(noGit.status).toBe(409);
  expect(await noGit.json()).toMatchObject({ error: { code: "not_a_repository" } });
  await rm(path, { recursive: true, force: true });
  const missing = await app.request(changes, { headers });
  expect(missing.status).toBe(409);
  expect(await missing.json()).toMatchObject({ error: { code: "rig_unavailable" } });
});
