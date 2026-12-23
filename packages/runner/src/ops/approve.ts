import {
  type ApplyChangeSetResult,
  type ApproveArgs,
  applyChangeSet,
  approveArgsSchema,
  CURRICULUM_FILE,
  describeChange,
  error,
  isResearched,
  NODES_DIR,
  type Rig,
} from "@learn-rig/contract";
import { isScalar, parseDocument } from "yaml";
import { readBlob } from "../git/history.js";
import { headCommit, type Repo } from "../git/repo.js";
import {
  readinessProblems,
  rigAfter,
  type SitePlan,
  sitesForApproved,
  sitesForProposed,
  sourcelessLines,
} from "../plan/approval.js";
import { openPages } from "../plan/open-pages.js";
import { planWrites } from "../plan/write-plan.js";
import type { DeterministicOpDefinition, OpContext, OpProblem, TaskPlan } from "./types.js";

/**
 * `rig approve <rig>` (FEAT-005 TASK-002): approves a proposed curriculum, or applies its
 * pending change set, deterministically and in one commit. Renamed nodes' folders move byte
 * for byte, so layer hashes, and the learner flags tied to them, are unchanged.
 *
 * A researched plan also gets its sites (FEAT-025): every planned page must open under the sites
 * the course will have, then those sites are allowed in the same commit. On an approved course the
 * same happens for the sites that still wait.
 */

/** What approving the committed rig would do. */
export type ApprovalPlan =
  | { readonly kind: "approve"; readonly text: string }
  | {
      readonly kind: "apply";
      readonly text: string;
      readonly result: ApplyChangeSetResult;
      /** Every file under the renamed nodes' old folders at HEAD (`from` → `to` paths). */
      readonly moves: readonly { readonly from: string; readonly to: string }[];
    }
  | { readonly kind: "nothing" };

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** Reads a committed rig file exactly (BOM and line endings kept); throws when not UTF-8. */
export async function readExact(
  repo: Repo,
  commit: string,
  path: string,
): Promise<string | undefined> {
  const bytes = await readBlob(repo, commit, path);
  return bytes === undefined ? undefined : utf8.decode(bytes);
}

/** The files to move for each rename: every committed file under `nodes/<from>/`. */
export function movesFor(
  rig: Rig,
  renames: readonly { readonly from: string; readonly to: string }[],
): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (const rename of renames) {
    const prefix = `${NODES_DIR}/${rename.from}/`;
    for (const file of rig.files) {
      if (file.startsWith(prefix)) {
        out.push({ from: file, to: `${NODES_DIR}/${rename.to}/${file.slice(prefix.length)}` });
      }
    }
  }
  return out;
}

/** Works out what to approve from the committed rig and its `curriculum.yaml` text. */
export function planApproval(rig: Rig | undefined, text: string | undefined): ApprovalPlan {
  const curriculum = rig?.curriculum;
  if (rig === undefined || curriculum === undefined || text === undefined) {
    return { kind: "nothing" };
  }
  if (curriculum.status === "proposed") {
    return { kind: "approve", text };
  }
  if (curriculum.pendingChangeSet === undefined) {
    return { kind: "nothing" };
  }
  const result = applyChangeSet(text, curriculum);
  return { kind: "apply", text, result, moves: movesFor(rig, result.renames) };
}

/** `curriculum.yaml` with only the `status` value set to `approved`; every other byte kept. */
export function approveStatus(text: string): string {
  const doc = parseDocument(text);
  const node = doc.get("status", true);
  if (!isScalar(node) || !node.range) {
    throw new Error("curriculum.yaml has no plain `status` value to set");
  }
  return `${text.slice(0, node.range[0])}approved${text.slice(node.range[1])}`;
}

/** One line per problem of a change set that cannot be applied. */
function problemLines(result: ApplyChangeSetResult): string[] {
  return result.diagnostics.map(
    (d) =>
      `  ${d.file}${d.line === undefined ? "" : `:${d.line}`} ${d.field} ${d.code}: ${d.message}`,
  );
}

async function loadPlan(
  repo: Repo,
  commit: string | null,
  rig: Rig | undefined,
): Promise<ApprovalPlan> {
  if (commit === null || rig === undefined) {
    return { kind: "nothing" };
  }
  return planApproval(rig, await readExact(repo, commit, CURRICULUM_FILE));
}

interface ApproveTask {
  readonly plan: ApprovalPlan;
  readonly sites?: SitePlan | undefined;
}

const taskOf = (task: TaskPlan) => task.data as ApproveTask;

/** A planned page that didn't open, so nothing was approved. */
export interface UnreadablePage {
  readonly url: string;
  readonly topics: readonly string[];
  readonly code: string;
  readonly message: string;
}

/** What `planReport` holds, also in the JSON result of a job. */
export interface ApproveReport {
  /** Sites the course may read since this job. */
  readonly addedSites: readonly string[];
  /** Lines that name the topics of an approved, researched course that have no source. */
  readonly withoutSource: readonly string[];
  readonly unreadable?: readonly UnreadablePage[];
}

const NOTHING: ApproveReport = { addedSites: [], withoutSource: [] };
const reports = new WeakMap<object, ApproveReport>();

/** The sites this approval settles, for the course as it will be. */
function sitePlan(rig: Rig | undefined, plan: ApprovalPlan): SitePlan | undefined {
  if (rig?.curriculum === undefined) return undefined;
  if (plan.kind === "approve") return sitesForProposed(rig);
  if (plan.kind === "nothing") return sitesForApproved(rig);
  const after = rigAfter(rig, plan.result);
  const sites = after === undefined ? undefined : sitesForApproved(after);
  // Problems name topics by the ids they still have.
  const current = new Map(plan.result.renames.map(({ from, to }) => [to, from]));
  return sites === undefined
    ? undefined
    : {
        ...sites,
        pages: sites.pages.map(({ url, topics }) => ({
          url,
          topics: topics.map((id) => current.get(id) ?? id),
        })),
      };
}

/** Opens the pages under the sites the course will have; the ones that failed come back. */
async function unreadablePages(
  ctx: OpContext<ApproveArgs>,
  { pages, sites }: SitePlan,
): Promise<UnreadablePage[]> {
  const blocked = ctx.head?.research?.avoid ?? [];
  const results = await openPages(
    pages,
    { openPage: (url) => ctx.openPage(url, { domains: sites, blocked }) },
    { taskId: "approve", clock: ctx.now, log: ctx.recordPlanningEvent, signal: ctx.signal },
  );
  return pages.flatMap(({ url, topics }) => {
    const result = results.get(url);
    return result !== undefined && "problem" in result ? [{ url, topics, ...result.problem }] : [];
  });
}

/** `rig.yaml` with the sites the course gets; nothing when the list stays as it is. */
async function siteWrites(ctx: OpContext<ApproveArgs>, sites: SitePlan | undefined) {
  if (sites === undefined || ctx.head === undefined) return {};
  const { manifest } = ctx.head;
  const { sourcePolicy } = manifest;
  const web = { ...sourcePolicy.web, domains: [...sites.sites] };
  const next = { ...ctx.head, manifest: { ...manifest, sourcePolicy: { ...sourcePolicy, web } } };
  return planWrites(ctx.head, next, ctx.readHead);
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export const approveOp: DeterministicOpDefinition<ApproveArgs> = {
  name: "approve",
  version: "1.1.0",
  mode: "deterministic",
  argsSchema: approveArgsSchema,
  requiresApproved: false,
  // Ids were assigned when the change set was written; moved files keep their exact bytes.
  exactWrites: true,
  async checkRepo({ repo, rig }): Promise<readonly OpProblem[]> {
    const commit = await headCommit(repo);
    const plan = await loadPlan(repo, commit, rig).catch(() => undefined);
    if (plan?.kind === "approve" && rig !== undefined) {
      return readinessProblems(rig).map((message) => ({ exitCode: 3, message }));
    }
    if (plan?.kind !== "apply" || commit === null) {
      return [];
    }
    const problems: OpProblem[] = [];
    for (const move of plan.moves) {
      try {
        await readExact(repo, commit, move.from);
      } catch {
        problems.push({
          exitCode: 3,
          message: `cannot move ${move.from}: it is not UTF-8 text; move nodes/${move.from.split("/")[1]}/ by hand with \`git mv\`, then approve again`,
        });
      }
    }
    return problems;
  },
  async planTasks(ctx) {
    const plan = await loadPlan(ctx.repo, ctx.headCommit, ctx.head);
    const data: ApproveTask = { plan, sites: sitePlan(ctx.head, plan) };
    if (plan.kind === "apply") {
      const nodes = new Set<string>();
      for (const rename of plan.result.renames) {
        nodes.add(rename.from);
        nodes.add(rename.to);
      }
      return [{ id: "approve", scope: "change-set", nodes: [...nodes].sort(), data }];
    }
    const scope = plan.kind === "nothing" && data.sites !== undefined ? "sites" : "curriculum";
    return [{ id: "approve", scope, nodes: [], data }];
  },
  describePlan(_ctx, tasks) {
    const pages = tasks.reduce((sum, task) => sum + (taskOf(task).sites?.pages.length ?? 0), 0);
    return pages === 0 ? [] : [`${count(pages, "planned page")} must open before approval.`];
  },
  planReport: (ctx) => reports.get(ctx) ?? NOTHING,
  async apply(ctx, task) {
    const { plan, sites } = taskOf(task);
    if (plan.kind === "nothing" && sites === undefined) {
      return { writes: {}, message: "nothing to approve" };
    }
    if (plan.kind === "apply" && plan.result.diagnostics.length > 0) {
      throw new Error(
        `the pending change set cannot be applied:\n${problemLines(plan.result).join("\n")}`,
      );
    }
    const { head, headCommit: commit } = ctx;
    if (commit === null || head === undefined) {
      throw new Error("the rig has no commits");
    }
    if (sites !== undefined) {
      const hosts = sites.problems.map((site) => `${site} is not a site name`);
      if (hosts.length > 0) throw new Error(hosts.join("\n"));
      const unreadable = await unreadablePages(ctx, sites);
      if (unreadable.length > 0) {
        reports.set(ctx, { ...NOTHING, unreadable });
        return {
          writes: {},
          message: "",
          diagnostics: unreadable.map(({ url, topics, message }) =>
            error(
              "plan.page.unreadable",
              `${NODES_DIR}/${topics[0]}/sources.yaml`,
              "planned",
              `${url} can't be used: ${message}`,
            ),
          ),
        };
      }
    }
    const after = plan.kind === "apply" ? rigAfter(head, plan.result) : head;
    reports.set(ctx, {
      addedSites: sites?.added ?? [],
      withoutSource:
        plan.kind !== "approve" && after !== undefined && isResearched(after)
          ? sourcelessLines(after)
          : [],
    });
    const manifest = await siteWrites(ctx, sites);
    const added = sites?.added.length ?? 0;
    const allowed = added === 0 ? "" : count(added, "site");
    if (plan.kind === "nothing") {
      return { writes: manifest, message: allowed };
    }
    const also = allowed === "" ? "" : ` and ${allowed}`;
    if (plan.kind === "approve") {
      return {
        writes: { [CURRICULUM_FILE]: approveStatus(plan.text), ...manifest },
        message: `curriculum${also}`,
      };
    }
    const writes: Record<string, string | null> = {
      [CURRICULUM_FILE]: plan.result.text,
      ...manifest,
    };
    for (const move of plan.moves) {
      const content = await readExact(ctx.repo, commit, move.from);
      if (content === undefined) {
        throw new Error(`${move.from} is missing at HEAD`);
      }
      writes[move.to] = content;
      writes[move.from] = null;
    }
    const changes = head.curriculum?.pendingChangeSet?.changes.length ?? 0;
    return { writes, message: `change set (${count(changes, "change")})${also}` };
  },
  async describeDryRun(ctx, tasks) {
    const lines: string[] = [];
    for (const task of tasks) {
      const { plan, sites } = taskOf(task);
      if (plan.kind === "nothing") {
        if (sites === undefined)
          lines.push("the curriculum is already approved; nothing to approve");
      } else if (plan.kind === "approve") {
        lines.push("would approve the proposed curriculum (status: approved)");
      } else if (plan.result.diagnostics.length > 0) {
        lines.push("the pending change set cannot be applied:", ...problemLines(plan.result));
      } else {
        lines.push("would apply the pending change set:");
        for (const change of ctx.head?.curriculum?.pendingChangeSet?.changes ?? []) {
          lines.push(`  ${describeChange(change)}`);
        }
        for (const rename of plan.result.renames) {
          lines.push(`would move nodes/${rename.from}/ to nodes/${rename.to}/`);
        }
      }
      if ((sites?.added.length ?? 0) > 0) {
        lines.push("would allow these sites, each with the sites below it:");
        lines.push(...(sites?.added ?? []).map((site) => `  ${site}`));
      }
      if ((sites?.pages.length ?? 0) > 0) {
        lines.push("a dry run opens no pages, so approval may still stop at one");
      }
    }
    return lines;
  },
};
