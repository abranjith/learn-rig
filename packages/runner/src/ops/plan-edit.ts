import {
  applyPlanEdits,
  blockedSites,
  CONTRACT_VERSION,
  type ContractRangeEdit,
  checkPlanEdits,
  type DeepenEdit,
  error,
  lessonRequests,
  type OpenedPage,
  type PlanEdit,
  type PlanEditArgs,
  type PlanEditNote,
  type PlanEditProblem,
  pageAddress,
  planEditArgsSchema,
  type Rig,
  rangeExcludesBefore,
} from "@learn-rig/contract";
import semver from "semver";
import type { z } from "zod";
import { openPages } from "../plan/open-pages.js";
import { planWrites } from "../plan/write-plan.js";
import type { DeterministicOpDefinition, OpContext } from "./types.js";

export { setContractRange } from "../plan/write-plan.js";

/**
 * `plan-edit` (FEAT-024, FEAT-025): exact changes to a course's plan, all or none, in one commit
 * that can be undone. It runs no agent and works on proposed and approved courses.
 */

type AnyEdit = PlanEdit | ContractRangeEdit | DeepenEdit;

/** What `planReport` holds, also in the JSON result of a job. */
export interface PlanEditReport {
  readonly answered?: ReturnType<typeof lessonRequests>;
  /** What changed and what follows from it; empty when nothing was saved. */
  readonly notes: readonly PlanEditNote[];
  /** Why nothing was saved, when that showed only after the job started. */
  readonly problems?: readonly PlanEditProblem[];
}

const TASK_ID = "plan-edit";
const reports = new WeakMap<object, PlanEditReport>();

/** True when the course's range already rules out every version the edit rules out. */
function hasRange(rig: Rig, range: string): boolean {
  const lowest = semver.minVersion(range);
  return lowest !== null && rangeExcludesBefore(rig.manifest.contract, lowest.version);
}

function headOf(ctx: OpContext<PlanEditArgs>): Rig {
  if (ctx.head === undefined) {
    throw new Error("plan-edit needs a committed course");
  }
  return ctx.head;
}

const isRange = (edit: AnyEdit): edit is ContractRangeEdit => edit.type === "contract-range";

/** The page an edit adds, with its topic when the edit names one; undefined for other edits. */
function pageToAdd(edit: AnyEdit): { url: string; topic?: string } | undefined {
  if (edit.type === "add-page") return { url: edit.url, topic: edit.topic };
  if (edit.type !== "answer-request" || edit.answer !== "allow") return undefined;
  const { target } = edit;
  if (target.type !== "page") return undefined;
  return { url: target.url, ...(target.node === undefined ? {} : { topic: target.node }) };
}

/** Stands in for pages that aren't opened yet, to see which topics the edits touch. */
function unopenedPages(edits: readonly AnyEdit[]): Map<number, OpenedPage> {
  return new Map(
    edits.flatMap((edit, index) => {
      const page = pageToAdd(edit);
      const address = page === undefined ? undefined : pageAddress(page.url);
      if (address === undefined || "problem" in address) return [];
      const { url } = address;
      return [[index, { url, title: url, mediaType: "text/html", openedAt: "", chars: 0 }]];
    }),
  );
}

/** The course after the edits, with the ranges the internal edit asks for. */
function changed(rig: Rig, edits: readonly AnyEdit[], pages?: ReadonlyMap<number, OpenedPage>) {
  const result = applyPlanEdits(rig, edits, pages);
  let next = result.next;
  const raised: string[] = [];
  for (const { range } of edits.filter(isRange)) {
    if (next !== undefined && !hasRange(next, range)) {
      next = { ...next, manifest: { ...next.manifest, contract: range } };
      raised.push(range);
    }
  }
  return { ...result, next, raised };
}

/** The commit subject: what changed, in the learner's words. */
function subject(notes: readonly PlanEditNote[], raised: readonly string[]): string {
  const changes = [
    ...raised.map((range) => `raise the contract range to ${range}`),
    ...notes.filter(({ kind }) => kind === "change").map(({ message }) => message.slice(0, -1)),
  ];
  return changes.length === 1
    ? (changes[0] ?? "")
    : `${changes.length} changes: ${changes.join("; ")}`;
}

/** Opens the pages to add under the blocks that hold at the end of the list. */
async function openAdded(ctx: OpContext<PlanEditArgs>, rig: Rig, edits: readonly AnyEdit[]) {
  const wanted = edits.flatMap((edit, index) => {
    const page = pageToAdd(edit);
    const address = page === undefined ? undefined : pageAddress(page.url);
    return address === undefined || "problem" in address
      ? []
      : [{ index, topic: page?.topic, url: address.url }];
  });
  const pages = new Map<number, OpenedPage>();
  const problems: PlanEditProblem[] = [];
  if (wanted.length === 0) {
    return { pages, problems };
  }
  const after = changed(rig, edits, unopenedPages(edits)).next ?? rig;
  const blocked = blockedSites(after);
  const read = await openPages(
    wanted.map(({ url, topic }) => ({ url, topics: topic === undefined ? [] : [topic] })),
    { openPage: (url) => ctx.openPage(url, { blocked }) },
    { taskId: TASK_ID, clock: ctx.now, log: ctx.recordPlanningEvent, signal: ctx.signal },
  );
  for (const { index, url } of wanted) {
    const result = read.get(url);
    if (result === undefined) continue;
    if ("page" in result) {
      pages.set(index, result.page);
    } else {
      const message = `${url} can't be used: ${result.problem.message}`;
      problems.push({ index, code: "plan.page.unreadable", message });
    }
  }
  return { pages, problems };
}

export const planEditOp: DeterministicOpDefinition<PlanEditArgs> = {
  name: "plan-edit",
  version: "1.2.0",
  mode: "deterministic",
  argsSchema: planEditArgsSchema as z.ZodType<PlanEditArgs>,
  requiresApproved: false,
  // The files keep their bytes, and the ids are the course's own.
  exactWrites: true,
  writesResearchFile: true,
  checkArgs({ edits }, rig) {
    return [
      ...edits
        .filter(isRange)
        .filter(({ range }) => !semver.satisfies(CONTRACT_VERSION, range))
        .map(
          ({ range }) =>
            `the contract range \`${range}\` doesn't include Rig Contract ${CONTRACT_VERSION}, the version this learn-rig reads`,
        ),
      ...(rig === undefined ? [] : checkPlanEdits(rig, edits).map(({ message }) => message)),
    ];
  },
  async planTasks(ctx) {
    const rig = headOf(ctx);
    const { edits } = ctx.args;
    const { next, notes } = changed(rig, edits, unopenedPages(edits));
    // The addresses stand for titles that only the opened pages can give.
    const opens = ({ index }: PlanEditNote) => {
      const edit = edits[index];
      return edit !== undefined && pageToAdd(edit) !== undefined;
    };
    const known = notes.filter((note) => !opens(note));
    const adding = applyPlanEdits(rig, edits).notes.filter(opens);
    reports.set(ctx, { notes: [...known, ...adding].sort((a, b) => a.index - b.index) });
    if (next === undefined) {
      return [];
    }
    if (Object.keys(await planWrites(rig, next, ctx.readHead)).length === 0) {
      return [];
    }
    const topics = new Set([...rig.content.keys(), ...next.content.keys()]);
    const removed = (rig.curriculum?.tracks ?? []).flatMap(({ nodes }) => nodes.map((n) => n.id));
    const left = new Set(next.curriculum?.tracks.flatMap(({ nodes }) => nodes.map((n) => n.id)));
    const nodes = [
      ...[...topics].filter((id) => rig.content.get(id) !== next.content.get(id)),
      ...removed.filter((id) => !left.has(id)),
    ];
    return [{ id: TASK_ID, scope: "rig", nodes: [...new Set(nodes)].sort() }];
  },
  async apply(ctx) {
    const rig = headOf(ctx);
    const { edits } = ctx.args;
    const opened = await openAdded(ctx, rig, edits);
    const result = changed(rig, edits, opened.pages);
    const problems = [...opened.problems, ...result.problems].sort((a, b) => a.index - b.index);
    if (problems.length > 0 || result.next === undefined) {
      reports.set(ctx, { notes: [], problems });
      return {
        writes: {},
        message: "",
        diagnostics: problems.map(({ index, code, message }) =>
          error(code, ".", `edits[${index}]`, message),
        ),
      };
    }
    const before = lessonRequests(rig).filter((r) => !r.answered);
    const answered = lessonRequests(result.next).filter(
      (r) =>
        r.answered &&
        before.some(
          (old) =>
            old.node === r.node &&
            old.depth === r.depth &&
            old.page === r.page &&
            old.site === r.site,
        ),
    );
    reports.set(ctx, { notes: result.notes, ...(answered.length ? { answered } : {}) });
    return {
      writes: await planWrites(rig, result.next, ctx.readHead),
      message: subject(result.notes, result.raised),
    };
  },
  planReport: (ctx) => reports.get(ctx) ?? { notes: [] },
  async describeDryRun(ctx) {
    const rig = headOf(ctx);
    const { edits } = ctx.args;
    const adding = edits.some((edit) => pageToAdd(edit) !== undefined);
    return [
      ...edits
        .filter(isRange)
        .filter(({ range }) => !hasRange(rig, range))
        .map(
          ({ range }) => `would raise the contract range from ${rig.manifest.contract} to ${range}`,
        ),
      ...(reports.get(ctx)?.notes ?? []).map(({ message }) => message),
      ...(adding ? ["A dry run doesn't open pages, so a page to add may still be refused."] : []),
    ];
  },
};
