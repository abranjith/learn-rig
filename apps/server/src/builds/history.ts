import { type BuildProblem, type JobLogEvent, parseWorkScope } from "@learn-rig/contract";

/** A lesson or a challenge; not a comparison, a question or a flashcard. */
const COUNTED = /^node:[^/]+\/(?:L\d|scenarios)$/;

interface ChildWork {
  readonly scopes: Map<string, string>;
  readonly ended: Set<string>;
  readonly failed: Map<string, BuildProblem>;
  planned: number | undefined;
  stopCode?: string;
}

/**
 * What a build did so far, as far as its status needs it: when lessons were finished, and which
 * ones couldn't be written. Fed with the events of the build and of its children, in any mix.
 */
export class BuildHistory {
  readonly #children = new Map<string, ChildWork>();
  readonly #parts = new Map<string, Extract<JobLogEvent, { type: "part_end" }>>();
  /** Children whose results are in a `part_end`. */
  readonly #settled = new Set<string>();
  readonly #finished: number[] = [];
  readonly #waits: { from: number; to: number }[] = [];
  #start: number | undefined;

  addParent(event: JobLogEvent): void {
    const at = Date.parse(event.at);
    if (event.type === "job_start") this.#start = at;
    else if (event.type === "part_end") {
      // A part that a usage limit split ends more than once; the last one has everything.
      this.#parts.set(event.part, event);
      for (const id of event.jobs) this.#settled.add(id);
    } else if (event.type === "build_state") {
      const last = this.#waits.at(-1);
      if (last?.to === Number.POSITIVE_INFINITY) last.to = at;
      if (event.state === "waiting") this.#waits.push({ from: at, to: Number.POSITIVE_INFINITY });
    }
  }

  addChild(id: string, event: JobLogEvent): void {
    let child = this.#children.get(id);
    if (!child) {
      child = { scopes: new Map(), ended: new Set(), failed: new Map(), planned: undefined };
      this.#children.set(id, child);
    }
    if (event.type === "job_plan") {
      child.planned = event.tasks.length;
      for (const { taskId, scope } of event.tasks) child.scopes.set(taskId, scope);
    } else if (event.type === "task_start") child.scopes.set(event.taskId, event.scope);
    else if (event.type === "job_stopped") child.stopCode = event.code;
    else if (event.type === "task_end") {
      child.ended.add(event.taskId);
      const scope = child.scopes.get(event.taskId);
      if (scope === undefined || !COUNTED.test(scope)) return;
      const { node, level } = parseWorkScope(scope);
      if (event.status === "succeeded") this.#finished.push(Date.parse(event.at));
      else if (event.status === "failed" && node !== undefined)
        child.failed.set(scope, {
          scope,
          node,
          ...(level === undefined ? {} : { level }),
          code: event.error?.code ?? "failed",
          message: "",
        });
    }
  }

  isSettled(child: string): boolean {
    return this.#settled.has(child);
  }

  /** Ended and planned tasks of a child, for parts that can't be counted in the course. */
  childProgress(id: string): { done: number; total: number } {
    const child = this.#children.get(id);
    const done = child?.ended.size ?? 0;
    return { done, total: Math.max(done, child?.planned ?? child?.scopes.size ?? 0) };
  }

  /** Milliseconds of work, without waiting, at which each lesson or challenge was finished. */
  finishedAt(): number[] {
    const start = this.#start;
    if (start === undefined) return [];
    return this.#finished
      .map((at) => {
        const waited = this.#waits.reduce(
          (sum, { from, to }) => sum + Math.max(0, Math.min(at, to) - from),
          0,
        );
        return Math.max(0, at - start - waited);
      })
      .sort((a, b) => a - b);
  }

  /** What failed or was skipped. Some of it may have been written since. */
  problems(): { failed: BuildProblem[]; skipped: BuildProblem[] } {
    const counted = (problems: Iterable<BuildProblem>) =>
      [...problems].filter(({ scope }) => COUNTED.test(scope));
    const parts = [...this.#parts.values()];
    const failed = new Map<string, BuildProblem>();
    for (const problem of counted(parts.flatMap((part) => part.failed)))
      failed.set(problem.scope, problem);
    for (const [id, child] of this.#children) {
      if (this.#settled.has(id)) continue;
      // A task that ended with the reason the whole job stopped isn't at fault itself.
      for (const problem of child.failed.values())
        if (problem.code !== child.stopCode && problem.code !== "aborted")
          failed.set(problem.scope, problem);
    }
    const skipped = new Map<string, BuildProblem>();
    for (const problem of counted(parts.flatMap((part) => part.skipped)))
      if (!failed.has(problem.scope)) skipped.set(problem.scope, problem);
    return { failed: [...failed.values()], skipped: [...skipped.values()] };
  }
}
