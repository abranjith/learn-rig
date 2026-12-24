// @module-tag git
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseJobLog, splitFrontMatter } from "@learn-rig/contract";
import { hashSourceText } from "@learn-rig/runner";
import { beforeEach, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { authorQuestion } from "../../../packages/runner/test/helpers/author.js";
import { workspaceAgent } from "../../../packages/runner/test/helpers/test-ops.js";
import { UsageError } from "../src/errors.js";
import type { Prompter } from "../src/prompts.js";
import { rewriteQuestion } from "../src/refresh-print.js";
import { type GitRig, gitRig } from "./helpers/git-rig.js";
import { rig, tempDir } from "./helpers/io.js";

/** `rig refresh` shows its list and rewrites exactly that, once the learner agrees (FEAT-030). */

let repo: GitRig;
let homedir: string;
let note: string;
const lesson = () => readFileSync(join(repo.rigDir, "nodes/side-breathing/L0.md"), "utf8");
const commits = async () => Number(await repo.git("rev-list", "--count", "HEAD"));

beforeEach(async () => {
  repo = await gitRig();
  homedir = tempDir("learn-rig-home-");
  const local = tempDir("learn-rig-notes-");
  mkdirSync(join(local, "freestyle"));
  note = join(local, "freestyle", "breathing.md");
  writeFileSync(note, "Keep a regular cadence.\n");
  const records = join(repo.rigDir, "nodes/side-breathing/sources.yaml");
  const hash = await hashSourceText("Keep a regular cadence.\n");
  writeFileSync(records, readFileSync(records, "utf8").replace(/sha256:[0-9a-f]{64}/, hash));
  const path = join(repo.rigDir, "nodes/side-breathing/L0.md");
  writeFileSync(path, lesson().replace("status: draft", "status: reviewed"));
  await repo.git("commit", "-qam", "record the note");
  await rig(["sources", "add", "coaching-notes", "--local", local], { homedir });
});
const editNote = (text = "Keep a steady cadence throughout.\n") => writeFileSync(note, text);

function agent() {
  return workspaceAgent((ws) => {
    mkdirSync(join(ws.dir, "out"), { recursive: true });
    ws.write("out/L0.md", splitFrontMatter(ws.read("current/L0.md")).body);
    const { items } = parse(ws.read("current/L0.questions.yaml")) as { items: unknown[] };
    const more = [7, 8, 9, 10].map((index) => authorQuestion(index));
    ws.write("out/L0.questions.yaml", stringify({ items: [...items, ...more].slice(0, 5) }));
    ws.write(
      "sources.json",
      JSON.stringify([
        {
          id: "n1",
          via: { type: "local", source: "coaching-notes", path: "freestyle/breathing.md" },
        },
      ]),
    );
    return [
      { type: "tool_call", id: "r", tool: { kind: "file_read", path: note }, input: {} },
      { type: "tool_result", id: "r", isError: false, denied: false, content: "text" },
    ];
  });
}
const asked: string[] = [];
function answers(answer: boolean | "leave", before = () => {}): Prompter {
  asked.length = 0;
  const unused = () => Promise.reject(new Error("unexpected question"));
  return {
    input: unused,
    password: unused,
    checkbox: unused,
    async confirm(message) {
      asked.push(message);
      before();
      if (answer === "leave") throw new UsageError("cancelled at the prompt; nothing was created");
      return answer;
    },
  };
}
async function refresh(args: readonly string[] = [], prompter?: Prompter) {
  const adapter = agent();
  const result = await rig(["refresh", repo.rigDir, "--node", "side-breathing", ...args], {
    env: repo.env,
    homedir,
    services: { adapter },
    ...(prompter === undefined ? {} : { prompter }),
  });
  return { ...result, runs: adapter.calls.length };
}

describe("rig refresh", { timeout: 60_000 }, () => {
  it("asks with the exact list, and rewrites it on yes", async () => {
    editNote();
    const result = await refresh([], answers(true));
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(asked).toEqual(["Rewrite 1 lesson now?"]);
    expect(result.out).toContain("changed side-breathing/n1");
    // Shown once, although the sources were read again.
    expect(result.out.split("was checked by a person and will need checking again.")).toHaveLength(
      2,
    );
    expect(await commits()).toBe(3);
    expect(lesson()).toContain("status: draft");
  });

  it("no and Ctrl+C change nothing", async () => {
    editNote();
    const no = await refresh([], answers(false));
    expect(no).toMatchObject({ code: 0, runs: 0 });
    expect(no.out).toContain("Nothing was rewritten.");
    expect(await refresh([], answers("leave"))).toMatchObject({ code: 2, runs: 0 });
    expect(await commits()).toBe(2);
  });

  it("stops when the sources change while the question is open", async () => {
    editNote();
    const result = await refresh(
      [],
      answers(true, () => editNote("Something else.\n")),
    );
    expect(result).toMatchObject({ code: 3, runs: 0 });
    expect(result.err).toContain("the sources changed again since this list was made");
    expect(await commits()).toBe(2);
  });

  it("without a terminal it needs --yes or the digest of the list", async () => {
    editNote();
    const refused = await refresh();
    expect(refused).toMatchObject({ code: 3, runs: 0 });
    expect(refused.out).toContain("refresh side-breathing: L0");
    expect(refused.err).toContain(
      "nothing was rewritten; add --yes to rewrite these lessons without being asked",
    );
    const json = await refresh(["--json"]);
    expect(json.code).toBe(3);
    const { digest, rewrite } = JSON.parse(json.out);
    expect(rewrite).toEqual([
      { node: "side-breathing", levels: ["L0"], bridges: [], checkedByPerson: ["L0"] },
    ]);
    const dry = await refresh(["--dry-run"]);
    expect(dry).toMatchObject({ code: 0, runs: 0 });
    expect(await refresh(["--expect", `sha256:${"0".repeat(64)}`])).toMatchObject({
      code: 3,
      runs: 0,
    });
    expect(await commits()).toBe(2);
    expect(await refresh(["--expect", digest])).toMatchObject({ code: 0, runs: 1 });
    editNote("And again.\n");
    expect(await refresh(["--yes"])).toMatchObject({ code: 0, runs: 1 });
    expect(await commits()).toBe(4);
  });

  it("nothing to rewrite asks nothing", async () => {
    for (const args of [[], ["--yes"], ["--dry-run"]]) {
      const result = await refresh(args, answers("leave"));
      expect(result).toMatchObject({ code: 0, runs: 0 });
      expect(result.out).toContain("nothing to rewrite: every cited source is unchanged");
    }
    expect(asked).toEqual([]);
  });

  it("a check with a job id is stored, and one without writes nothing", async () => {
    editNote();
    const jobs = join(homedir, "learn-rig", "jobs");
    const logs = () => readdirSync(jobs).filter((name) => name.endsWith(".jsonl"));
    const before = logs();
    const plain = await refresh(["--check-only", "--json"]);
    const { digest } = JSON.parse(plain.out);
    expect(logs()).toEqual(before);
    const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
    expect(await refresh(["--check-only", "--job-id", id])).toMatchObject({ code: 0, runs: 0 });
    const { events } = parseJobLog(readFileSync(join(jobs, `${id}.jsonl`), "utf8"));
    expect(events.find(({ type }) => type === "refresh_plan")).toMatchObject({ digest });
    expect(events.at(-1)).toMatchObject({ type: "job_end", commits: 0, exitCode: 0 });
    expect(await commits()).toBe(2);
  });
});

it("words the question for lessons and comparisons", () => {
  const unit = (levels: string[], bridges: string[]) => ({
    rewrite: [{ node: "a", levels, bridges, checkedByPerson: [] }],
  });
  expect(rewriteQuestion(unit(["L0"], ["b"]))).toBe("Rewrite 1 lesson and 1 comparison now?");
  expect(rewriteQuestion(unit(["L0", "L1"], []))).toBe("Rewrite 2 lessons now?");
  expect(rewriteQuestion(unit([], ["a", "b"]))).toBe("Rewrite 2 comparisons now?");
});
