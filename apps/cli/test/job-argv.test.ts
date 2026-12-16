import { jobRequestSchema } from "@learn-rig/contract";
import { buildJobArgv, ENCODED_REVISE_ARGV } from "@learn-rig/server";
import { expect, it } from "vitest";
import { defaultRegistrars } from "../src/commands/index.js";
import { buildProgram, shellJobArgs } from "../src/main.js";
import { captureIo } from "./helpers/io.js";

const rig = "6a1c5601-2a1d-4ae8-b461-18b502ac55e0";
const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const path = process.cwd();
const note = "--model=test & draft";
const values = [
  [
    "author",
    { level: "L0", tracks: ["first", "second"], phase: "phase", regenerate: true },
    { level: "L0", track: ["first", "second"], phase: "phase", regenerate: true },
    [],
  ],
  [
    "assess",
    { what: "scenarios", count: 4, node: "target" },
    { what: "scenarios", count: "4", node: "target" },
    [],
  ],
  ["quiz", { node: "target", level: "L1" }, { node: "target", level: "L1", count: "2" }, []],
  [
    "refresh",
    { checkOnly: true, includeUnreadable: true, limit: 2 },
    { checkOnly: true, includeUnreadable: true, limit: "2" },
    [],
  ],
  ["next", { limit: 1 }, { limit: "1" }, []],
  ["review", { bridges: false, track: "one" }, { bridges: false, track: "one" }, []],
  ["revise", { note }, {}, [note]],
  ["approve", {}, {}, []],
  [
    "bridge-add",
    { bridge: "test", label: "--text", familiar: "A & B" },
    { label: "--text", familiar: "A & B" },
    ["test"],
  ],
  ["revert", { job: id }, { rig: path }, []],
] as const;

it.each(values)(
  "parses the server argv for %s with the real CLI",
  async (op, args, options, extra) => {
    const request = jobRequestSchema.parse({
      op,
      rig,
      args,
      flags: {
        model: "test model",
        maxBudgetUsd: 1.5,
        concurrency: 2,
        gitInit: false,
        dryRun: true,
      },
    });
    const argv = buildJobArgv(request, path, id);
    expect(argv.at(-1)).toBe(`--job-id=${id}`);
    const io = captureIo({ env: { LEARN_RIG_SHELL_JOB: "1" } });
    const root = buildProgram(io, defaultRegistrars);
    const command =
      op === "bridge-add"
        ? root.commands
            .find((cmd) => cmd.name() === "bridge")
            ?.commands.find((cmd) => cmd.name() === "add")
        : root.commands.find((cmd) => cmd.name() === op);
    if (!command) throw new Error("missing CLI command");
    let called = false;
    command.action((...received) => {
      called = true;
      expect(received.slice(0, 1 + extra.length)).toEqual([op === "revert" ? id : path, ...extra]);
      expect(received[1 + extra.length]).toMatchObject({
        ...options,
        jobId: id,
        model: "test model",
        maxBudgetUsd: "1.5",
        concurrency: "2",
        gitInit: false,
        dryRun: true,
      });
    });
    await root.parseAsync(shellJobArgs(argv, "1"), { from: "user" });
    expect(called).toBe(true);
  },
);

it("restores the Windows terminal's encoded revise note before parsing the flags", () => {
  const quoted = '"two words"';
  expect(
    shellJobArgs(
      ["revise", path, "--", Buffer.from(quoted).toString("base64url"), `--job-id=${id}`],
      ENCODED_REVISE_ARGV,
    ),
  ).toEqual(["revise", path, `--job-id=${id}`, "--", quoted]);
});
