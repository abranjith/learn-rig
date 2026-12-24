import { type JobLogEvent, jobLogEventSchema } from "@learn-rig/contract";
import { expect, it } from "vitest";
import {
  commit,
  jobEnd,
  jobStart,
  type LogData,
  taskEnd,
  taskId,
  taskStart,
} from "../../server/test/helpers/job-logs.js";
import type { CliIo } from "../src/main.js";
import { createProgressPrinter } from "../src/progress.js";
import { createStatusLine, trackBuild } from "../src/status-line.js";

const BUILD = "01ARZ3NDEKTSV4RRFFQ69G5FA0";
const PART = "01ARZ3NDEKTSV4RRFFQ69G5FA1";
const scope = "node:subnets-and-routing/L0";
const CLEAR = "\r\u001b[2K";

function terminal(
  part: { isTTY?: boolean; columns?: number; env?: CliIo["env"]; json?: boolean } = {},
) {
  const chunks: string[] = [];
  const write = (chunk: string) => chunks.push(chunk);
  const io = {
    stdout: { isTTY: part.isTTY ?? true, columns: part.columns ?? 100, write },
    stderr: { write: (chunk: string) => chunks.push(`err:${chunk}`) },
    env: part.env ?? {},
  } as unknown as CliIo;
  return { chunks, io, line: createStatusLine(io, part.json ?? false) };
}

function feed(columns?: number) {
  const { chunks, line } = terminal(columns === undefined ? {} : { columns });
  if (!line) throw new Error("no status line");
  const print = createProgressPrinter((text) => line.io.stdout.write(`${text}\n`));
  const track = trackBuild(line.status);
  const seqs = new Map<string, number>();
  return {
    /** What is written for one event. */
    send(jobId: string, data: LogData | Record<string, unknown>): string {
      const seq = seqs.get(jobId) ?? 0;
      seqs.set(jobId, seq + 1);
      const event: JobLogEvent = jobLogEventSchema.parse({
        at: "2026-01-01T00:00:00.000Z",
        ...data,
        v: 1,
        jobId,
        seq,
      });
      chunks.length = 0;
      print(event);
      track(event);
      return chunks.join("");
    },
    line,
    chunks,
  };
}
const tool = (value: Record<string, unknown>) => ({
  type: "agent_event",
  taskId: taskId(scope),
  attempt: 1,
  event: { type: "tool_call", seq: 0, tool: value },
});
const status = (text: string) => `${CLEAR}  subnets-and-routing/L0: ${text}`;

it("rewrites one line with what a build is doing, below the permanent lines", () => {
  const { send } = feed();
  send(BUILD, jobStart("build", undefined));
  send(PART, jobStart("author", undefined, { parent: BUILD }));
  expect(send(PART, taskStart(scope))).toBe(
    `  ${taskId(scope)}: started\n  subnets-and-routing/L0: writing`,
  );
  expect(
    send(PART, tool({ kind: "web_fetch", url: "https://docs.aws.amazon.com/vpc/?secret=1" })),
  ).toBe(status("reading docs.aws.amazon.com"));
  // Another page of the same site says nothing new.
  expect(send(PART, tool({ kind: "web_fetch", url: "https://docs.aws.amazon.com/ec2/" }))).toBe("");
  expect(send(PART, tool({ kind: "file_read", path: "task.md" }))).toBe(status("reading sources"));
  expect(send(PART, tool({ kind: "file_write", path: "out/L0.md" }))).toBe(status("writing"));
  expect(
    send(PART, { type: "ids_assigned", taskId: taskId(scope), attempt: 1, assignments: [] }),
  ).toBe(status("checking"));
  // The line is cleared before a permanent one, and comes back below it.
  expect(send(PART, { type: "retry", taskId: taskId(scope), attempt: 2, reason: "gate" })).toBe(
    `${CLEAR}  ${taskId(scope)}: retrying (gate)\n  subnets-and-routing/L0: retrying`,
  );
  const other = "node:route-tables/L1";
  expect(send(PART, taskStart(other))).toBe(
    `${CLEAR}  ${taskId(other)}: started\n  route-tables/L1: writing (1 more)`,
  );
  expect(send(PART, taskEnd(other))).toBe(status("retrying"));
  expect(send(PART, commit(scope, "abcdef1"))).toContain("committed abcdef1\n");
  expect(send(PART, taskEnd(scope))).toBe(CLEAR);
  expect(send(PART, jobEnd())).toBe("");
});

it("is cleared when a part ends early, and starts again with the next one", () => {
  const { send } = feed();
  send(BUILD, jobStart("build", undefined));
  send(PART, jobStart("author", undefined, { parent: BUILD }));
  send(PART, taskStart(scope));
  expect(send(PART, jobEnd("cancelled"))).toBe(CLEAR);
  const next = "01ARZ3NDEKTSV4RRFFQ69G5FA2";
  send(next, jobStart("author", undefined, { parent: BUILD }));
  expect(send(next, taskStart(scope))).toContain("subnets-and-routing/L0: writing");
});

it("gives way to messages on either output, and stays inside the width", () => {
  const { send, line, chunks } = feed(20);
  send(BUILD, jobStart("build", undefined));
  send(PART, jobStart("author", undefined, { parent: BUILD }));
  expect(send(PART, taskStart(scope)).split("\n").at(-1)).toBe("  subnets-and-routi");
  chunks.length = 0;
  line.io.stderr.write("log\n");
  line.io.stdout.write("Part 2 of 2\n");
  expect(chunks).toEqual([CLEAR, "err:log\n", "Part 2 of 2\n"]);
});

it("is only for builds", () => {
  const { send } = feed();
  send(PART, jobStart("author", undefined));
  expect(send(PART, taskStart(scope))).toBe(`  ${taskId(scope)}: started\n`);
});

it.each([
  ["without a terminal", { isTTY: false }],
  ["with --json", { json: true }],
  ["in a task of the app", { env: { LEARN_RIG_SHELL_JOB: "1" } }],
  ["in a terminal that can't rewrite a line", { env: { TERM: "dumb" } }],
])("isn't there %s", (_where, part) => {
  expect(terminal(part).line).toBeUndefined();
});
