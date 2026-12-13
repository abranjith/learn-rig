import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { parseJobLog, ulidSchema } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createJobIdFactory } from "../../src/job/ids.js";
import { createJobLog, JobLogError } from "../../src/job/log.js";
import { createLogger, isLogLevel } from "../../src/job/logger.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "learn-rig-jobs-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const JOB = "01JF0000000000000000000000";
const clock = () => Date.UTC(2026, 11, 12, 10, 0, 0);

describe("createJobIdFactory", () => {
  it("makes 26-character ULIDs that sort in creation order within one millisecond", () => {
    const next = createJobIdFactory(() => 1_700_000_000_000);
    const ids = Array.from({ length: 50 }, () => next());
    for (const id of ids) {
      expect(id).toHaveLength(26);
      expect(ulidSchema.safeParse(id).success).toBe(true);
    }
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(50);
  });

  it("encodes the clock", () => {
    const a = createJobIdFactory(() => 1_000)();
    const b = createJobIdFactory(() => 2_000_000_000_000)();
    expect(a < b).toBe(true);
  });
});

describe("createJobLog", () => {
  it("appends events with v, jobId, at and an increasing seq", async () => {
    const log = createJobLog(dir, JOB, { clock, strict: true });
    log.write({ type: "task_start", taskId: "t1", scope: "node:a", attempt: 1 });
    log.write({ type: "retry", taskId: "t1", attempt: 2, reason: "gates" });
    log.close();
    const parsed = parseJobLog(await readFile(join(dir, `${JOB}.jsonl`), "utf8"));
    expect(parsed.invalidLines).toEqual([]);
    expect(parsed.events.map((e) => [e.seq, e.type, e.jobId, e.at])).toEqual([
      [0, "task_start", JOB, "2026-12-12T10:00:00.000Z"],
      [1, "retry", JOB, "2026-12-12T10:00:00.000Z"],
    ]);
  });

  it("writes each event through to the file at once", async () => {
    const log = createJobLog(dir, JOB, { clock, strict: true });
    log.write({ type: "task_start", taskId: "t1", scope: "s", attempt: 1 });
    expect(await readFile(log.path, "utf8")).toContain('"task_start"');
    log.close();
  });

  it("cuts a 10 KiB tool_result in the log", async () => {
    const log = createJobLog(dir, JOB, { clock, strict: true });
    log.write({
      type: "agent_event",
      taskId: "t1",
      attempt: 1,
      event: {
        type: "tool_result",
        seq: 3,
        id: "c1",
        isError: false,
        denied: false,
        content: "x".repeat(10 * 1024),
      },
    });
    log.close();
    const [event] = parseJobLog(await readFile(log.path, "utf8")).events;
    expect(event?.type).toBe("agent_event");
    const inner = (event as unknown as { event: { content: string; truncated?: boolean } }).event;
    expect(inner.content).toHaveLength(2048);
    expect(inner.truncated).toBe(true);
  });

  it("throws on an invalid event in strict mode", () => {
    const log = createJobLog(dir, JOB, { clock, strict: true });
    expect(() =>
      log.write({ type: "retry", taskId: "Not An Id", attempt: 1, reason: "x" }),
    ).toThrow(JobLogError);
    log.close();
  });

  it("drops an invalid event and logs it in production, never throwing", async () => {
    const lines: string[] = [];
    const destination = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(String(chunk));
        callback();
      },
    });
    const logger = createLogger({ level: "error", destination });
    const log = createJobLog(dir, JOB, { clock, logger });
    expect(log.write({ type: "retry", taskId: "Bad Id", attempt: 1, reason: "x" })).toBeUndefined();
    log.write({ type: "retry", taskId: "ok", attempt: 1, reason: "x" });
    log.close();
    const events = parseJobLog(await readFile(log.path, "utf8")).events;
    expect(events.map((e) => e.seq)).toEqual([0]);
    expect(lines.join("")).toContain("invalid retry event");
  });

  it("refuses writes after close", () => {
    const log = createJobLog(dir, JOB, { clock });
    log.close();
    log.close();
    expect(() => log.write({ type: "retry", taskId: "ok", attempt: 1, reason: "x" })).toThrow(
      /closed/,
    );
  });

  it.skipIf(process.platform === "win32")("creates the file with mode 0600", async () => {
    const log = createJobLog(dir, JOB, { clock });
    log.close();
    expect((await stat(log.path)).mode & 0o777).toBe(0o600);
  });
});

describe("createLogger", () => {
  it("redacts prompts and MCP secrets", () => {
    const lines: string[] = [];
    const destination = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(String(chunk));
        callback();
      },
    });
    const logger = createLogger({ level: "info", destination });
    logger.info({ prompt: "secret prompt", server: { env: { TOKEN: "s3" } } }, "hello");
    const text = lines.join("");
    expect(text).toContain("hello");
    expect(text).not.toContain("secret prompt");
    expect(text).not.toContain("s3");
  });

  it("defaults to warn for an unknown level", () => {
    expect(createLogger({ level: "loud" }).level).toBe("warn");
    expect(createLogger().level).toBe("warn");
    expect(isLogLevel("debug")).toBe(true);
  });
});
