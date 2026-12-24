import { jobRequestSchema, MAX_PLAN_EDIT_CHARS, type PlanEdit } from "@learn-rig/contract";
import { buildJobArgv, buildNewArgv, ENCODED_REVISE_ARGV } from "@learn-rig/server";
import { expect, it } from "vitest";
import { defaultRegistrars } from "../src/commands/index.js";
import { buildProgram, shellJobArgs } from "../src/main.js";
import { captureIo } from "./helpers/io.js";

const rig = "6a1c5601-2a1d-4ae8-b461-18b502ac55e0";
const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const path = process.cwd();
const note = "--model=test & draft";
const DIGEST = `sha256:${"a".repeat(64)}`;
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
  ["revise", { note }, { research: true }, [note]],
  ["revise", { note, noResearch: true }, { research: false }, [note]],
  ["revise", { deepen: { tracks: ["first"] } }, { deepen: ["first"], research: true }, [undefined]],
  [
    "revise",
    { deepen: { tracks: ["first", "second"], to: "L2" }, shareNames: DIGEST, keepPrivate: ["one"] },
    { deepen: ["first", "second"], to: "L2", shareNames: DIGEST, keepPrivate: ["one"] },
    [undefined],
  ],
  [
    "revise",
    { note: '"quoted" 100% ^&|', deepen: { tracks: ["first"] } },
    { deepen: ["first"] },
    ['"quoted" 100% ^&|'],
  ],
  ["author", { level: "L1", nodes: ["a", "b"] }, { level: "L1", node: ["a", "b"] }, []],
  [
    "research",
    { pending: true, tracks: ["first"], shareNames: DIGEST, keepPrivate: ["one", "two"] },
    { pending: true, track: ["first"], shareNames: DIGEST, keepPrivate: ["one", "two"] },
    [],
  ],
  ["approve", {}, {}, []],
  ["research", {}, {}, []],
  ["research", { tracks: ["first", "second"] }, { track: ["first", "second"] }, []],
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

const PAGE = "https://www.example.org/a%20b?q=%22x%22&y=1=2";
const EDITS: readonly PlanEdit[] = [
  { type: "remove-topic", topic: "soil" },
  { type: "remove-chapter", chapter: "stems" },
  { type: "order-topics", chapter: "roots", topics: ["roots-overview", "water", "soil"] },
  { type: "order-chapters", chapters: ["fruit", "roots"] },
  { type: "drop-depth", chapter: "roots", level: "L2" },
  { type: "order-parts", parts: ["l1-all", "l0-all"] },
  { type: "remove-part", part: "challenges" },
  { type: "block-site", site: "www.example.org" },
  { type: "allow-site", site: "https://docs.example.org/" },
  { type: "add-page", topic: "soil", url: PAGE },
  { type: "remove-page", topic: "soil", url: `${PAGE}#part` },
  { type: "discard-update" },
  { type: "remove-new", id: "compost" },
  {
    type: "answer-request",
    target: { type: "site", host: "www.example.org" },
    answer: "allow",
  },
  {
    type: "answer-request",
    target: { type: "page", url: PAGE, node: "soil" },
    answer: "refuse",
  },
  { type: "answer-request", target: { type: "page", url: PAGE }, answer: "dismiss" },
];

/** The edits the real command reads from the server's tokens, and its other options. */
async function editsFrom(edits: readonly PlanEdit[]) {
  const request = jobRequestSchema.parse({
    op: "plan-edit",
    rig,
    args: { edits },
    flags: { model: "test model", maxBudgetUsd: 1, concurrency: 2, gitInit: false, dryRun: true },
  });
  const argv = buildJobArgv(request, path, id);
  const root = buildProgram(captureIo({ env: { LEARN_RIG_SHELL_JOB: "1" } }), defaultRegistrars);
  const command = root.commands
    .find((cmd) => cmd.name() === "plan")
    ?.commands.find((cmd) => cmd.name() === "edit");
  let options: Record<string, unknown> = {};
  command?.action((folder, given) => {
    expect(folder).toBe(path);
    options = given;
  });
  await root.parseAsync(shellJobArgs(argv, "1"), { from: "user" });
  expect(options).toMatchObject({ jobId: id, dryRun: true, gitInit: false });
  const read =
    Object.values(options).find(Array.isArray) ??
    // The one flag without a value leaves no list of its own.
    (options.discardChanges === true ? [{ type: "discard-update" }] : undefined);
  return { argv, edits: read };
}

it.each(EDITS.map((edit) => [edit.type, edit] as const))(
  "a %s edit reaches the real command unchanged",
  async (_type, edit) => {
    expect((await editsFrom([edit])).edits).toEqual([edit]);
  },
);

it("many edits keep their order, and an address travels encoded", async () => {
  expect((await editsFrom([...EDITS].reverse())).edits).toEqual([...EDITS].reverse());
  const { argv } = await editsFrom([
    { type: "add-page", topic: "soil", url: 'https://www.example.org/ä "b"' },
  ]);
  expect(argv).toContain("--add-page=soil=https://www.example.org/%C3%A4%20%22b%22");
});

it("the longest list fits on a Windows command line, also with addresses that grow", () => {
  const many = (url: string) =>
    Array.from({ length: 50 }, (_, index) => ({ type: "add-page", topic: `topic-${index}`, url }));
  const request = (url: string) =>
    jobRequestSchema.safeParse({ op: "plan-edit", rig, args: { edits: many(url) } });
  const longest = (letter: string) => {
    let size = 2000;
    while (!request(`https://www.example.org/${letter.repeat(size)}`).success) size -= 1;
    return request(`https://www.example.org/${letter.repeat(size)}`).data;
  };
  for (const letter of ["a", "語", "%22"]) {
    const data = longest(letter);
    if (data === undefined) throw new Error("no list fits");
    const line = buildJobArgv(data, `C:\\${"folder\\".repeat(500)}`, id).join('" "');
    expect(line.length).toBeLessThan(32_767 - 4096);
    expect(line.length).toBeGreaterThan(MAX_PLAN_EDIT_CHARS / 2);
  }
});

it.each([
  [
    { gitInit: true, model: "test model", maxTotalUsd: 2.5 },
    { gitInit: true, model: "test model", maxTotalUsd: "2.5" },
  ],
  [{ gitInit: false }, {}],
])(
  "the real `rig new` accepts the arguments of a course made in the app: %j",
  async (given, options) => {
    const library = "C:\\my library";
    const answers = "C:\\my home\\answers.json";
    const argv = buildNewArgv({ id: "house-plants", library, answers, jobId: id, ...given });
    const root = buildProgram(captureIo({ env: { LEARN_RIG_SHELL_JOB: "1" } }), defaultRegistrars);
    let received: unknown[] = [];
    root.commands
      .find((cmd) => cmd.name() === "new")
      ?.action((...all) => {
        received = all;
      });
    await root.parseAsync(shellJobArgs(argv, "1"), { from: "user" });
    expect(received[0]).toBe("house-plants");
    expect(received[1]).toMatchObject({ in: library, answers, jobId: id, ...options });
    if (!given.gitInit) expect(argv).not.toContain("--git-init");
  },
);
