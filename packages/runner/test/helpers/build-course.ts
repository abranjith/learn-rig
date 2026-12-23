import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type JobLogEvent, parseJobLog } from "@learn-rig/contract";
import type { ScriptedAdapter } from "../../src/agent/scripted.js";
import type { AgentEventDraft } from "../../src/agent/types.js";
import type { BuildEnv, BuildInput } from "../../src/build/run.js";
import { jobLogPath } from "../../src/job/log.js";
import { AUTHOR_SKILLS, authoredBody, authorQuestion, writeLesson } from "./author.js";
import { scenario } from "./scenario.js";
import { makeTempRig, type TempRig } from "./temp-repo.js";
import { type JobDirs, testEnv, usageEvent, workspaceAgent } from "./test-ops.js";

/**
 * A small course without lessons: one chapter with an overview, two topics and a review, written
 * in three parts (three overviews, two deeper lessons, one challenge).
 */
export const COURSE_UUID = "5b0c2a54-0f0e-4c43-9d8a-6a5e0f6a7b11";

const NODES = [
  ["basics-overview", "overview"],
  ["topic-a", "concept"],
  ["topic-b", "concept"],
  ["basics-boss", "boss"],
] as const;

export interface CourseOptions {
  readonly status?: "approved" | "proposed";
  readonly contract?: string;
  /** Files to add or replace, by path. */
  readonly files?: Readonly<Record<string, string>>;
}

export function courseFiles(options: CourseOptions = {}): Record<string, string> {
  return {
    "rig.yaml": `contract: ${options.contract ?? "^1.3.0"}
uuid: ${COURSE_UUID}
id: small-course
title: A small course
license: CC-BY-4.0
citations: optional
kinds:
  scenario: ^1.0.0
learner:
  persona: Someone curious.
levels:
  - label: Overview
    guidance: The core idea.
    wordBudget: 300
  - label: Working knowledge
    guidance: How it behaves.
    wordBudget: 600
mentor:
  name: Kit
  voice: Calm and brief.
boss:
  flavor: A short challenge.
sourcePolicy:
  web:
    domains: [example.org]
phases:
  - id: overviews
    title: Overview of every topic
    op: author
    args: { level: L0 }
  - id: deeper
    title: Working knowledge
    op: author
    args: { level: L1 }
  - id: reviews
    title: Reviews
    op: assess
    args: { what: scenarios }
`,
    "curriculum.yaml": [
      `status: ${options.status ?? "approved"}`,
      "tracks:",
      "  - id: basics",
      "    title: Basics",
      "    nodes:",
      ...NODES.map(
        ([id, role]) => `      - { id: ${id}, title: ${id.replace("-", " ")}, role: ${role} }`,
      ),
      "",
    ].join("\n"),
    ...options.files,
  };
}

export function writeFiles(dir: string, files: Readonly<Record<string, string>>): void {
  for (const [path, text] of Object.entries(files)) {
    const file = join(dir, ...path.split("/"));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

/** The course in its own temporary repository, with one commit. */
export async function makeCourse(options: CourseOptions = {}): Promise<TempRig> {
  const temp = await makeTempRig("swimming-mini", { commit: false });
  for (const path of ["rig.yaml", "curriculum.yaml", "nodes", "proposals", "calibration"]) {
    rmSync(join(temp.rigDir, path), { recursive: true, force: true });
  }
  writeFiles(temp.rigDir, courseFiles(options));
  await temp.git("add", "-A");
  await temp.git("commit", "-qm", "course");
  return temp;
}

/** A planned web page of a topic, as `sources.yaml` holds it. */
export function plannedPage(name: string, openedAt: string): string {
  return `records: []
planned:
  - id: ${name}
    via: { type: web, tool: web, url: "https://example.org/${name}" }
    title: ${name}
    mediaType: text/html
    why: It explains the topic.
    openedAt: ${openedAt}
    chars: 2000
`;
}

/** What one scripted run is about: `topic-a/L0`, or `challenge`. */
export type Work = string;
export type Handler = (work: Work, run: number) => AgentEventDraft[] | undefined;

export const failure = (): AgentEventDraft[] => [
  { type: "error", code: "max_turns", message: "the turn limit was reached", retryable: false },
];
export const usageLimit = (resetsAt?: string): AgentEventDraft[] => [
  {
    type: "error",
    code: "usage_limited",
    message: "limit reached",
    retryable: true,
    ...(resetsAt === undefined ? {} : { resetsAt }),
  },
];

export interface CourseAgent {
  readonly adapter: ScriptedAdapter;
  /** What each run was about, in order. */
  readonly work: Work[];
}

/** Writes good lessons and challenges, unless the handler returns other events. */
export function courseAgent(handler: Handler = () => undefined, costUsd = 0): CourseAgent {
  const work: Work[] = [];
  const adapter = workspaceAgent((ws) => {
    const [, node, level] =
      ws.spec.op === "assess" ? [] : (/# Author (\S+) at (L\d)/.exec(ws.read("task.md")) ?? []);
    const about = node === undefined ? "challenge" : `${node}/${level}`;
    work.push(about);
    const other = handler(about, work.length);
    if (other !== undefined) return other;
    if (node === undefined || level === undefined) {
      const scenarios = ["one", "two", "three", "four"].map((id) => scenario(id, `Design ${id}`));
      return [usageEvent(costUsd), { type: "structured_output", value: { scenarios } }];
    }
    writeLesson(ws, {
      level,
      body: authoredBody("", { prefix: level === "L0" ? "b" : "c" }),
      questions: [1, 2, 3, 4].map((n) =>
        authorQuestion(n, `q-${level.toLowerCase()}-${n}`, level === "L0" ? "b1" : "c1"),
      ),
    });
    return [usageEvent(costUsd)];
  });
  return { adapter, work };
}

/** A clock that only moves when the build sleeps. */
export function fakeTime(start = "2026-12-24T00:00:00.000Z") {
  let now = Date.parse(start);
  const sleeps: number[] = [];
  /** Runs during a sleep, with its number from 1. */
  let during: (count: number) => void | Promise<void> = () => {};
  return {
    sleeps,
    clock: () => new Date(now),
    advance: (ms: number) => {
      now += ms;
    },
    onSleep(work: typeof during) {
      during = work;
    },
    async sleep(ms: number) {
      sleeps.push(ms);
      now += ms;
      await during(sleeps.length);
    },
  };
}

export function buildInput(
  temp: TempRig,
  args: Partial<BuildInput["args"]> = {},
  options: BuildInput["options"] = {},
): BuildInput {
  return {
    rigDir: temp.rigDir,
    name: "small-course",
    args: { approve: false, pauseAfterPart: false, ...args },
    options: { concurrency: 1, ...options },
  };
}

export function buildEnv(
  temp: TempRig,
  dirs: JobDirs,
  agent: CourseAgent,
  overrides: Partial<BuildEnv> = {},
): BuildEnv {
  return testEnv(temp, dirs, {
    adapter: agent.adapter,
    skillsDir: AUTHOR_SKILLS,
    registry: {},
    clock: () => new Date("2026-12-24T00:00:00.000Z"),
    ...overrides,
  });
}

export function eventsOf(
  dirs: Pick<JobDirs, "jobsDir">,
  id: string | null,
): readonly JobLogEvent[] {
  return parseJobLog(readFileSync(jobLogPath(dirs.jobsDir, id ?? ""), "utf8")).events;
}

/** The events of one type. */
export function ofType<T extends JobLogEvent["type"]>(events: readonly JobLogEvent[], type: T) {
  return events.filter((e): e is Extract<JobLogEvent, { type: T }> => e.type === type);
}
