import type { Rig } from "@learn-rig/contract";
import { toContentId, withSuffix } from "./slug.js";

/** Id namespaces the runner assigns in. Beats stay layer-scoped (FEAT-002 D7). */
export type IdNamespace = "node" | "track" | "item";

/** One id the runner chose for a suggestion, for the job log. */
export interface IdAssignment {
  readonly namespace: IdNamespace | "beat";
  readonly suggested: string;
  readonly assigned: string;
}

/**
 * The ids a job may not hand out again (plan §7 "Stable content identity"): every id in the rig
 * at HEAD, retired or not, and every id in a `formerly` list, so ids are never reused. Each
 * claim is reserved for the task that made it.
 */
export class IdReservations {
  /** id → the task that claimed it, or null for ids already in the rig. */
  readonly #taken: Record<IdNamespace, Map<string, string | null>> = {
    node: new Map(),
    track: new Map(),
    item: new Map(),
  };
  /**
   * Ids that name a live entry at HEAD (not a `formerly` alias): id → its home (the node folder
   * for items, "" for tracks and nodes) and whether it is retired.
   */
  readonly #live: Record<IdNamespace, Map<string, { home: string; retired: boolean }>> = {
    node: new Map(),
    track: new Map(),
    item: new Map(),
  };

  /** Seeds the reservations from the rig at HEAD (or none, for a rig not committed yet). */
  static fromRig(rig: Rig | undefined): IdReservations {
    const reservations = new IdReservations();
    for (const namespace of ["track", "node", "item"] as const) {
      for (const id of existingIds(rig, namespace)) {
        reservations.#taken[namespace].set(id, null);
      }
    }
    for (const track of rig?.curriculum?.tracks ?? []) {
      reservations.#live.track.set(track.id, { home: "", retired: track.retired });
      for (const node of track.nodes) {
        reservations.#live.node.set(node.id, { home: "", retired: node.retired });
      }
    }
    for (const [folder, content] of rig?.content ?? []) {
      for (const item of content.practice) {
        reservations.#live.item.set(item.id, { home: folder, retired: item.retired });
      }
    }
    return reservations;
  }

  /**
   * True when the id names a live entry at HEAD in `home` (the node folder for items): the one
   * place an existing id may appear without being treated as new.
   */
  isLive(namespace: IdNamespace, id: string, home = ""): boolean {
    return this.#live[namespace].get(id)?.home === home;
  }

  /** True when the id names a live entry at HEAD that is not retired. */
  isActive(namespace: IdNamespace, id: string): boolean {
    return this.#live[namespace].get(id)?.retired === false;
  }

  /** True when the id exists in the rig at HEAD. */
  existed(namespace: IdNamespace, id: string): boolean {
    return this.#taken[namespace].get(id) === null;
  }

  /** The task that claimed the id in this job, if any. */
  owner(namespace: IdNamespace, id: string): string | undefined {
    return this.#taken[namespace].get(id) ?? undefined;
  }

  /**
   * Claims an id for a task: the suggestion as a content id if it is free (or already this
   * task's, so a retry gets the same id), else `<id>-2`, `-3`, …. `used` holds the ids this
   * call already handed out, so two suggestions alike in one output still get different ids.
   */
  claim(
    namespace: IdNamespace,
    suggestion: string,
    task: string,
    fallbackPrefix: string = namespace,
    used: ReadonlySet<string> = new Set(),
  ): string {
    const base = toContentId(suggestion, fallbackPrefix);
    const taken = this.#taken[namespace];
    for (let n = 1; ; n += 1) {
      const candidate = n === 1 ? base : withSuffix(base, n);
      if (used.has(candidate)) {
        continue;
      }
      const holder = taken.get(candidate);
      if (holder === undefined) {
        taken.set(candidate, task);
        return candidate;
      }
      if (holder === task) {
        return candidate;
      }
    }
  }
}

function existingIds(rig: Rig | undefined, namespace: IdNamespace): Set<string> {
  const out = new Set<string>();
  if (rig === undefined) {
    return out;
  }
  if (namespace === "track") {
    for (const track of rig.curriculum?.tracks ?? []) {
      out.add(track.id);
    }
  } else if (namespace === "node") {
    for (const track of rig.curriculum?.tracks ?? []) {
      for (const node of track.nodes) {
        out.add(node.id);
        for (const old of node.formerly) {
          out.add(old);
        }
      }
    }
    // Folders without a curriculum entry still name ids that learner history may point to.
    for (const folder of rig.content.keys()) {
      out.add(folder);
    }
  } else {
    for (const content of rig.content.values()) {
      for (const item of content.practice) {
        out.add(item.id);
        for (const old of item.formerly) {
          out.add(old);
        }
      }
    }
  }
  return out;
}
