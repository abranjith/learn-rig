import type { JobLogEvent } from "@learn-rig/contract";
import { ApiError } from "../../api/client.js";
import { planCopy } from "../../copy/plan.js";

const { failure } = planCopy;
const KNOWN: Readonly<Record<string, string>> = {
  "plan.site.cited": failure.siteCited,
  "plan.site.blocked": failure.siteBlocked,
  "plan.page.unreadable": failure.pageUnreadable,
  "plan.page.duplicate": failure.pageDuplicate,
  "plan.topic.unknown": failure.changed,
  "plan.chapter.unknown": failure.changed,
  "plan.part.unknown": failure.changed,
  "plan.page.unknown": failure.changed,
  "plan.order.mismatch": failure.changed,
  "plan.update.none": failure.changed,
  "plan.update.unknown": failure.changed,
  "plan.request.unknown": failure.changed,
  "plan.request.open": failure.changed,
  "plan.topic.role": failure.keepsRole,
  "plan.topic.last": failure.keepsRole,
  "plan.part.started": failure.partStarted,
  "plan.parts.first": failure.order,
  "plan.parts.order": failure.order,
};

export interface TaskFailure {
  readonly text: string;
  /** False when the text can't say why, so the learner may want to open the task. */
  readonly known: boolean;
}

/** What to say about a change that wasn't saved, from the codes of its problems. */
export function taskFailure(codes: readonly (string | undefined)[]): TaskFailure {
  const code = codes.find((item) => item !== undefined && Object.hasOwn(KNOWN, item));
  return { text: (code && KNOWN[code]) || failure.other, known: code !== undefined };
}

/** The codes of the problems a task stopped at. */
export const codesIn = (events: readonly JobLogEvent[]) =>
  events.flatMap((event) =>
    event.type === "gate_result" && !event.ok ? event.diagnostics.map(({ code }) => code) : [],
  );

/** The codes of an edit the server refused before a task started. */
export const refusedCodes = (error: unknown) =>
  error instanceof ApiError && error.code === "plan_edit_refused"
    ? error.issues.map(({ code }) => code)
    : undefined;
