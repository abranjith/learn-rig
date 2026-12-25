import { z } from "zod";
import {
  buildPartSchema,
  buildProblemSchema,
  buildReasonSchema,
  buildStateSchema,
  buildTotalsSchema,
  buildUnitSchema,
} from "../build/state.js";
import { diagnosticSchema } from "../diagnostics.js";
import {
  contentHashSchema,
  contentIdSchema,
  hostnameSchema,
  levelIdSchema,
  rigUuidSchema,
  timestampSchema,
  ulidSchema,
} from "../ids.js";
import { sourceViaSchema } from "./sources.js";

/**
 * The JSONL job log `<home>/jobs/<job-id>.jsonl` (FEAT-004 §2): one event per line. It is the
 * progress feed (FEAT-011), the content audit trail with the commit trailers, and what FEAT-008
 * imports into `job` / `job_commit` (data_model.md §7). A crash leaves no `job_end`, which
 * readers take as an interrupted job. Browser-safe.
 */

/** Version of the job log format. */
export const JOB_LOG_VERSION = 1;

/** `tool_result.content` is cut to this many characters in the log. */
export const JOB_LOG_TOOL_RESULT_CHARS = 2048;

/** At most this many diagnostics are kept in a `gate_result`. */
export const JOB_LOG_MAX_DIAGNOSTICS = 50;

const count = z.number().int().nonnegative();
const attempt = z.number().int().min(1);
const taskId = contentIdSchema;
export const commitIdSchema = z.string().regex(/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/, {
  message: "commit must be a 40- or 64-character hex id",
});

const base = {
  v: z.literal(JOB_LOG_VERSION),
  jobId: ulidSchema,
  at: timestampSchema,
  seq: count,
};

export const jobOriginSchema = z.enum(["cli", "shell"]);
export const taskStatusSchema = z.enum(["succeeded", "failed", "cancelled", "skipped"]);
export const jobStatusSchema = z.enum(["succeeded", "failed", "cancelled"]);

const refreshRecord = { node: contentIdSchema, recordId: contentIdSchema, via: sourceViaSchema };
const refreshUnits = {
  node: contentIdSchema,
  /** Lessons, by level id. */
  levels: z.array(levelIdSchema),
  /** Comparisons, by bridge id. */
  bridges: z.array(contentIdSchema),
};
/**
 * What a refresh found and would rewrite: addresses, ids and counts, never text of a page or file.
 * The digest stands for this list, so agreeing to it agrees to nothing else.
 */
export const refreshPlanSchema = z.strictObject({
  digest: contentHashSchema,
  checked: count,
  unchanged: count,
  changed: z.array(z.strictObject({ ...refreshRecord, fetchedAt: timestampSchema })),
  unreadable: z.array(z.strictObject({ ...refreshRecord, code: z.string().min(1) })),
  rewrite: z.array(
    z.strictObject({
      ...refreshUnits,
      /** Lessons a person checked; they need checking again after a rewrite. */
      checkedByPerson: z.array(levelIdSchema),
    }),
  ),
  /** Affected, but not rewritten: they cite unreadable sources, or are beyond the limit. */
  leftAlone: z.array(z.strictObject(refreshUnits)),
});
export type RefreshPlan = z.infer<typeof refreshPlanSchema>;

/** Why a job could not start, for the app to explain. */
export const jobProblemCodeSchema = z.enum([
  "agent_missing",
  "agent_unsupported",
  "git_missing",
  "git_old",
  "git_identity",
  "git_consent",
  "folder_taken",
  "folder_failed",
  "source_missing",
  "page_unreadable",
  "answers_invalid",
  "internal",
]);
export type JobProblemCode = z.infer<typeof jobProblemCodeSchema>;

const part = {
  ...base,
  part: contentIdSchema,
  index: z.int().positive(),
  of: z.int().positive(),
  done: count,
  total: count,
};
export const jobLogEventSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...base,
    type: z.literal("build_plan"),
    parts: z.array(buildPartSchema).max(200),
    totals: buildTotalsSchema,
    continues: ulidSchema.optional(),
  }),
  z.strictObject({
    ...part,
    type: z.literal("part_start"),
    unit: buildUnitSchema,
    childJobId: ulidSchema,
  }),
  z.strictObject({
    ...part,
    type: z.literal("part_end"),
    status: z.enum(["complete", "incomplete", "skipped", "interrupted"]),
    jobs: z.array(ulidSchema),
    costUsd: z.number().nonnegative(),
    failed: z.array(buildProblemSchema).max(200),
    skipped: z.array(buildProblemSchema).max(200),
    more: z.strictObject({ failed: count, skipped: count }).optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("build_state"),
    state: buildStateSchema,
    reason: buildReasonSchema.optional(),
    message: z.string().max(500),
    continuesAt: timestampSchema.optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("job_start"),
    op: contentIdSchema,
    opVersion: z.string().min(1).max(32),
    origin: jobOriginSchema,
    /** The job this one belongs to. */
    parent: ulidSchema.optional(),
    rig: z.strictObject({
      uuid: rigUuidSchema.optional(),
      id: z.string().min(1).max(64).optional(),
      path: z.string().min(1),
    }),
    args: z.record(z.string(), z.unknown()),
    agent: z.strictObject({ adapter: z.string().min(1), version: z.string().min(1) }).optional(),
    model: z.string().min(1).max(200).optional(),
    concurrency: z.number().int().min(1).max(8),
    maxBudgetUsd: z.number().positive().optional(),
  }),
  /** The job could not start; the log then has no `job_start`. */
  z.strictObject({
    ...base,
    type: z.literal("job_problem"),
    code: jobProblemCodeSchema,
    /** Page addresses or source ids only; never answers, paths or raw error text. */
    items: z.array(z.string().min(1).max(2000)).max(20).optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("job_stopped"),
    code: z.string().min(1),
    message: z.string().min(1),
    resetsAt: timestampSchema.optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("job_plan"),
    tasks: z.array(z.strictObject({ taskId, scope: z.string().min(1).max(256) })),
  }),
  z.strictObject({
    ...base,
    type: z.literal("task_start"),
    taskId,
    scope: z.string().min(1).max(256),
    attempt,
  }),
  z.strictObject({
    ...base,
    type: z.literal("agent_event"),
    taskId,
    attempt,
    /** The agent-neutral event (FEAT-003 `AgentEvent`); never the prompt. */
    event: z.looseObject({ type: z.string().min(1), seq: count }),
  }),
  /** The agent of an attempt has started. `job_start.model` is only what was asked for. */
  z.strictObject({
    ...base,
    type: z.literal("agent_started"),
    taskId,
    attempt,
    model: z.string().min(1).max(200),
  }),
  z.strictObject({
    ...base,
    type: z.literal("ids_assigned"),
    taskId,
    attempt,
    practice: z
      .strictObject({
        kept: z.array(contentIdSchema),
        retired: z.array(contentIdSchema),
        added: z.array(contentIdSchema),
      })
      .optional(),
    assignments: z.array(
      z.strictObject({
        namespace: z.enum(["node", "track", "item", "beat"]),
        suggested: z.string(),
        assigned: contentIdSchema,
      }),
    ),
  }),
  z.strictObject({
    ...base,
    type: z.literal("source_checked"),
    node: contentIdSchema,
    recordId: contentIdSchema,
    via: sourceViaSchema,
    result: z.enum(["unchanged", "changed", "unreadable"]),
    hash: contentHashSchema.optional(),
    problem: z.strictObject({ code: z.string().min(1), message: z.string().min(1) }).optional(),
  }),
  /** Once, after every `source_checked` of a refresh. */
  z.strictObject({ ...base, type: z.literal("refresh_plan"), ...refreshPlanSchema.shape }),
  /** A page or note learn-rig opened, or refused to open, to check a proposed source. */
  z.strictObject({
    ...base,
    type: z.literal("page_checked"),
    taskId,
    attempt,
    /** Absent for a main reference of the outline. */
    topic: contentIdSchema.optional(),
    /** As the agent gave it. */
    via: sourceViaSchema,
    /** Web only, when the page was opened. */
    finalUrl: z.string().min(1).max(2048).optional(),
    /** Every host contacted or refused, in order; empty for notes. */
    hosts: z.array(z.string().min(1).max(253)).max(6),
    result: z.enum(["readable", "refused"]),
    thin: z.boolean().optional(),
    chars: count.optional(),
    /** Set when the result is `refused`. */
    problem: z
      .strictObject({ code: z.string().min(1), message: z.string().min(1).max(2000) })
      .optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("source_recorded"),
    taskId,
    node: contentIdSchema,
    recordId: contentIdSchema,
    via: sourceViaSchema,
    hash: contentHashSchema,
    /** Version of the runner's source text normalization (D5). */
    normalization: z.number().int().min(1),
  }),
  z.strictObject({
    ...base,
    type: z.literal("source_unrecorded"),
    taskId,
    node: contentIdSchema,
    recordId: contentIdSchema,
    reason: z.string().min(1).max(2000),
  }),
  /**
   * A page the agent opened through learn-rig's page tool (FEAT-023): every host that was
   * contacted or refused, so an open-web run can be checked afterwards.
   */
  z.strictObject({
    ...base,
    type: z.literal("web_page"),
    taskId,
    attempt,
    /** The address asked for. */
    url: z.string().min(1).max(2048),
    /** In order: one request and at most five redirects. */
    hops: z
      .array(z.strictObject({ host: z.string().min(1).max(253), contacted: z.boolean() }))
      .max(6),
    ok: z.boolean(),
    /** Set when `ok` is true; `chars` is the length of the page's whole text. */
    finalUrl: z.string().min(1).max(2048).optional(),
    mediaType: z.string().min(1).max(100).optional(),
    chars: count.optional(),
    /** Set when `ok` is false. */
    problem: z
      .strictObject({ code: z.string().min(1), message: z.string().min(1).max(2000) })
      .optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("gate_result"),
    taskId,
    attempt,
    ok: z.boolean(),
    errors: count,
    warnings: count,
    diagnostics: z.array(diagnosticSchema).max(JOB_LOG_MAX_DIAGNOSTICS),
  }),
  z.strictObject({
    ...base,
    type: z.literal("retry"),
    taskId,
    attempt,
    reason: z.string().min(1).max(64),
  }),
  z.strictObject({
    ...base,
    type: z.literal("usage"),
    taskId,
    attempt,
    costUsd: z.number().nonnegative().optional(),
    inputTokens: count,
    outputTokens: count,
    cacheReadTokens: count,
    cacheWriteTokens: count,
  }),
  z.strictObject({
    ...base,
    type: z.literal("commit"),
    taskId,
    sha: commitIdSchema,
    scope: z.string().min(1).max(256),
    committedAt: timestampSchema,
    paths: z.array(z.string().min(1)),
  }),
  z
    .strictObject({
      ...base,
      type: z.literal("site_requested"),
      taskId,
      node: contentIdSchema,
      level: levelIdSchema,
      site: hostnameSchema.optional(),
      page: z.url().max(2048).optional(),
      reason: z.string().min(1).max(300),
      saved: z.boolean(),
    })
    .refine((event) => (event.site === undefined) !== (event.page === undefined)),
  z.strictObject({
    ...base,
    type: z.literal("task_end"),
    taskId,
    status: taskStatusSchema,
    attempts: count.optional(),
    error: z.strictObject({ code: z.string().min(1), message: z.string() }).optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("job_end"),
    status: jobStatusSchema,
    exitCode: z.number().int().min(0).max(3),
    rigUuid: rigUuidSchema.optional(),
    commits: count,
    costUsd: z.number().nonnegative(),
  }),
]);
export type JobLogEvent = z.infer<typeof jobLogEventSchema>;
export type JobLogEventType = JobLogEvent["type"];

export interface ParsedJobLog {
  readonly events: readonly JobLogEvent[];
  /** The last line was cut off mid-write (a crash); the events before it are kept. */
  readonly truncatedTail: boolean;
  /** 1-based line numbers of lines that are not valid events. */
  readonly invalidLines: readonly number[];
}

/** Parses a job log. Never throws: bad lines are listed, a cut-off last line is tolerated. */
export function parseJobLog(text: string): ParsedJobLog {
  const lines = text.split("\n");
  const endsWithNewline = text.endsWith("\n");
  if (endsWithNewline) {
    lines.pop();
  }
  const events: JobLogEvent[] = [];
  const invalidLines: number[] = [];
  let truncatedTail = false;
  for (const [index, raw] of lines.entries()) {
    const line = raw.replace(/\r$/, "");
    if (line.trim() === "") {
      continue;
    }
    const isLast = index === lines.length - 1;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      if (isLast && !endsWithNewline) {
        truncatedTail = true;
      } else {
        invalidLines.push(index + 1);
      }
      continue;
    }
    const parsed = jobLogEventSchema.safeParse(value);
    if (parsed.success) {
      events.push(parsed.data);
    } else {
      invalidLines.push(index + 1);
    }
  }
  return { events, truncatedTail, invalidLines };
}
