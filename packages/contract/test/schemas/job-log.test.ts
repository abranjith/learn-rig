import { describe, expect, it } from "vitest";
import {
  JOB_LOG_VERSION,
  type JobLogEvent,
  jobLogEventSchema,
  parseJobLog,
} from "../../src/index.js";

const JOB = "01JF0000000000000000000000";
const base = { v: JOB_LOG_VERSION, jobId: JOB, at: "2026-12-12T10:00:00.000Z" } as const;
const SHA = "a".repeat(40);
const HASH = `sha256:${"b".repeat(64)}`;

/** One event of every type: the job log contract FEAT-008 imports (data_model.md §7). */
const EVERY_EVENT: JobLogEvent[] = [
  {
    ...base,
    seq: 0,
    type: "job_start",
    op: "author",
    opVersion: "1.0.0",
    origin: "cli",
    rig: { uuid: "72b1b4b8-a232-4270-87ad-a64eb202e625", id: "aws-mini", path: "/rigs/aws-mini" },
    args: { level: "L0" },
    agent: { adapter: "claude-code", version: "2.1.330" },
    model: "agent-default",
    concurrency: 2,
    maxBudgetUsd: 1,
  },
  {
    ...base,
    seq: 1,
    type: "task_start",
    taskId: "vpc-basics",
    scope: "node:vpc-basics/L0",
    attempt: 1,
  },
  {
    ...base,
    seq: 2,
    type: "agent_event",
    taskId: "vpc-basics",
    attempt: 1,
    event: { type: "text", seq: 0, text: "hi" },
  },
  {
    ...base,
    seq: 3,
    type: "ids_assigned",
    taskId: "vpc-basics",
    attempt: 1,
    assignments: [{ namespace: "item", suggested: "q1", assigned: "q1-2" }],
  },
  {
    ...base,
    seq: 4,
    type: "source_recorded",
    taskId: "vpc-basics",
    node: "vpc-basics",
    recordId: "n1",
    via: { type: "local", source: "notes", path: "a.md" },
    hash: HASH,
    normalization: 1,
  },
  {
    ...base,
    seq: 5,
    type: "source_unrecorded",
    taskId: "vpc-basics",
    node: "vpc-basics",
    recordId: "n2",
    reason: "no matching read",
  },
  {
    ...base,
    seq: 6,
    type: "gate_result",
    taskId: "vpc-basics",
    attempt: 1,
    ok: false,
    errors: 1,
    warnings: 0,
    diagnostics: [
      {
        severity: "error",
        code: "citation.missing",
        file: "nodes/x/L0.md",
        field: "beat#b1",
        message: "m",
      },
    ],
  },
  { ...base, seq: 7, type: "retry", taskId: "vpc-basics", attempt: 2, reason: "gates" },
  {
    ...base,
    seq: 8,
    type: "usage",
    taskId: "vpc-basics",
    attempt: 2,
    costUsd: 0.12,
    inputTokens: 1,
    outputTokens: 2,
    cacheReadTokens: 3,
    cacheWriteTokens: 4,
  },
  {
    ...base,
    seq: 9,
    type: "commit",
    taskId: "vpc-basics",
    sha: SHA,
    scope: "node:vpc-basics/L0",
    committedAt: "2026-12-12T10:00:01.000Z",
    paths: ["rigs/aws-mini/nodes/vpc-basics/L0.md"],
  },
  { ...base, seq: 10, type: "task_end", taskId: "vpc-basics", status: "succeeded", attempts: 2 },
  {
    ...base,
    seq: 11,
    type: "job_end",
    status: "succeeded",
    exitCode: 0,
    commits: 1,
    costUsd: 0.12,
  },
  {
    ...base,
    seq: 12,
    type: "web_page",
    taskId: "vpc-basics",
    attempt: 1,
    url: "https://docs.example.com/old",
    hops: [
      { host: "docs.example.com", contacted: true },
      { host: "www.example.org", contacted: true },
    ],
    ok: true,
    finalUrl: "https://www.example.org/new",
    mediaType: "text/html",
    chars: 6840,
  },
  {
    ...base,
    seq: 13,
    type: "job_plan",
    tasks: [{ taskId: "vpc-basics", scope: "node:vpc-basics/L0" }],
  },
  {
    ...base,
    seq: 14,
    type: "page_checked",
    taskId: "networking",
    attempt: 1,
    topic: "vpc-basics",
    via: { type: "web", tool: "web", url: "https://docs.example.com/old" },
    finalUrl: "https://www.example.org/",
    hosts: ["docs.example.com", "www.example.org"],
    result: "refused",
    problem: { code: "home_page", message: "it ended at the site's home page" },
  },
  {
    ...base,
    seq: 15,
    type: "refresh_plan",
    digest: HASH,
    checked: 5,
    unchanged: 3,
    changed: [
      {
        node: "vpc-basics",
        recordId: "s2",
        via: { type: "web", tool: "web", url: "https://docs.example.com/a" },
        fetchedAt: "2026-12-01T00:00:00Z",
      },
    ],
    unreadable: [
      {
        node: "vpc-basics",
        recordId: "n1",
        via: { type: "local", source: "notes", path: "a.md" },
        code: "not_found",
      },
    ],
    rewrite: [{ node: "vpc-basics", levels: ["L0"], bridges: ["azure"], checkedByPerson: ["L0"] }],
    leftAlone: [{ node: "vpc-basics", levels: ["L1"], bridges: [] }],
  },
  {
    ...base,
    seq: 99,
    type: "agent_started",
    taskId: "vpc-basics",
    attempt: 1,
    model: "claude-opus-5-6",
  },
];

const toText = (events: readonly unknown[]) => events.map((e) => `${JSON.stringify(e)}\n`).join("");

describe("jobLogEventSchema", () => {
  it.each(EVERY_EVENT.map((event) => [event.type, event]))("%s round-trips", (_type, event) => {
    expect(jobLogEventSchema.parse(JSON.parse(JSON.stringify(event)))).toEqual(event);
  });

  it("carries the fields data_model.md §7 needs for import", () => {
    const shape = (type: string) =>
      Object.keys(
        (
          jobLogEventSchema.options.find(
            (option) => option.shape.type.value === type,
          ) as unknown as { shape: Record<string, unknown> }
        ).shape,
      );
    expect(shape("job_start")).toEqual(
      expect.arrayContaining([
        "jobId",
        "at",
        "op",
        "opVersion",
        "origin",
        "rig",
        "args",
        "agent",
        "model",
      ]),
    );
    expect(shape("commit")).toEqual(
      expect.arrayContaining(["jobId", "taskId", "sha", "scope", "committedAt", "paths"]),
    );
    expect(shape("job_end")).toEqual(
      expect.arrayContaining([
        "jobId",
        "at",
        "status",
        "exitCode",
        "rigUuid",
        "commits",
        "costUsd",
      ]),
    );
  });

  it("refuses unknown fields and a bad job id", () => {
    expect(jobLogEventSchema.safeParse({ ...EVERY_EVENT[1], extra: 1 }).success).toBe(false);
    expect(jobLogEventSchema.safeParse({ ...EVERY_EVENT[1], jobId: "nope" }).success).toBe(false);
  });

  it("web_page: takes a refused page, and refuses 7 hops or an unknown field", () => {
    const page = EVERY_EVENT[12] as Extract<JobLogEvent, { type: "web_page" }>;
    const { finalUrl: _url, mediaType: _type, chars: _chars, ...rest } = page;
    const refused = {
      ...rest,
      ok: false,
      hops: [{ host: "printer.local", contacted: false }],
      problem: { code: "private_address", message: "not on the public web" },
    };
    expect(jobLogEventSchema.safeParse(refused).success).toBe(true);
    const hop = { host: "a.example", contacted: true };
    const hops = (length: number) => ({ ...page, hops: Array.from({ length }, () => hop) });
    expect(jobLogEventSchema.safeParse(hops(6)).success).toBe(true);
    expect(jobLogEventSchema.safeParse(hops(7)).success).toBe(false);
    expect(jobLogEventSchema.safeParse({ ...page, address: "192.0.2.1" }).success).toBe(false);
  });

  it("job_start takes a parent job's id, and refuses anything else", () => {
    const start = EVERY_EVENT[0];
    expect(jobLogEventSchema.safeParse(start).success).toBe(true);
    expect(jobLogEventSchema.safeParse({ ...start, parent: JOB }).success).toBe(true);
    expect(jobLogEventSchema.safeParse({ ...start, parent: "the-parent" }).success).toBe(false);
  });

  it("page_checked: a readable note has no topic, final address or hosts to give", () => {
    const {
      finalUrl: _url,
      problem: _problem,
      topic: _topic,
      ...rest
    } = EVERY_EVENT[14] as Extract<JobLogEvent, { type: "page_checked" }>;
    const note = {
      ...rest,
      via: { type: "local", source: "notes", path: "a.md" },
      hosts: [],
      result: "readable",
      thin: false,
      chars: 90,
    };
    expect(jobLogEventSchema.safeParse(note).success).toBe(true);
    expect(jobLogEventSchema.safeParse({ ...note, result: "unknown" }).success).toBe(false);
  });

  it("says why a job could not start, with a known code", () => {
    const problem = {
      ...base,
      seq: 0,
      type: "job_problem",
      code: "page_unreadable",
      items: ["https://a.example/"],
    };
    expect(jobLogEventSchema.parse(problem)).toEqual(problem);
    const { items: _items, ...bare } = problem;
    expect(jobLogEventSchema.safeParse(bare).success).toBe(true);
    expect(jobLogEventSchema.safeParse({ ...bare, code: "other" }).success).toBe(false);
    expect(jobLogEventSchema.safeParse({ ...bare, message: "raw" }).success).toBe(false);
  });

  it("keeps at most 50 diagnostics", () => {
    const gate = EVERY_EVENT[6] as Extract<JobLogEvent, { type: "gate_result" }>;
    const many = { ...gate, diagnostics: Array.from({ length: 51 }, () => gate.diagnostics[0]) };
    expect(jobLogEventSchema.safeParse(many).success).toBe(false);
  });
});

describe("parseJobLog", () => {
  it("parses a whole log", () => {
    const parsed = parseJobLog(toText(EVERY_EVENT));
    expect(parsed).toEqual({ events: EVERY_EVENT, truncatedTail: false, invalidLines: [] });
  });

  it("tolerates a cut-off last line and keeps the events before it", () => {
    const text = toText(EVERY_EVENT.slice(0, 3));
    const cut = `${text}${JSON.stringify(EVERY_EVENT[3]).slice(0, 20)}`;
    const parsed = parseJobLog(cut);
    expect(parsed.truncatedTail).toBe(true);
    expect(parsed.events).toHaveLength(3);
    expect(parsed.invalidLines).toEqual([]);
  });

  it("accepts a complete last line without a newline", () => {
    const text = toText(EVERY_EVENT.slice(0, 2)).trimEnd();
    expect(parseJobLog(text)).toMatchObject({ truncatedTail: false, invalidLines: [] });
    expect(parseJobLog(text).events).toHaveLength(2);
  });

  it("lists lines with an unknown version or broken JSON", () => {
    const text =
      toText([EVERY_EVENT[0], { ...EVERY_EVENT[1], v: 2 }]) +
      "{broken\n" +
      toText([EVERY_EVENT[2]]);
    const parsed = parseJobLog(text);
    expect(parsed.invalidLines).toEqual([2, 3]);
    expect(parsed.events).toHaveLength(2);
  });

  it("an event type nobody knows doesn't hide the other events", () => {
    const text = toText([EVERY_EVENT[0], { ...base, seq: 1, type: "from_later" }, EVERY_EVENT[11]]);
    expect(parseJobLog(text)).toMatchObject({
      events: [{ type: "job_start" }, { type: "job_end" }],
      invalidLines: [2],
    });
  });

  it("ignores blank lines and CRLF endings", () => {
    const text = `${toText(EVERY_EVENT.slice(0, 2)).replace(/\n/g, "\r\n")}\n`;
    expect(parseJobLog(text).events).toHaveLength(2);
    expect(parseJobLog("")).toEqual({ events: [], truncatedTail: false, invalidLines: [] });
  });
});
