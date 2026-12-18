import type { MasteryStateValue } from "@learn-rig/contract";
import type { LedgerEvent } from "../ledger/events.js";
import type { Aliases } from "./aliases.js";
import { PROGRESS_RULES, type ProgressRules } from "./rules.js";

/** Where a current, active node sits in the curriculum (for `applied`, FEAT-012 D5). */
export interface NodeTrack {
  trackId: string;
  role: "concept" | "overview" | "boss";
}

export interface ReviewStability {
  itemId: string;
  nodeId: string;
  stability: number;
}

/**
 * Pure: the mastery state of each node of one rig that has any progress. Nodes not in the
 * result are `unseen`. `applied` comes from graded bosses (FEAT-012).
 *
 * - `studied`: a layer of the node was read.
 * - `checked`: at one level the learner has read, enough distinct questions were answered
 *   correctly (retired questions still count, so mastery never goes down).
 * - `retained`: enough of the node's review items, of any kind, are mature.
 * - `applied` (outranks the rest): a passing grade of the node's boss scenario, for the boss
 *   node itself and for every non-boss node of its track first read before that grade. Without
 *   `tracks` (no loaded curriculum) only the boss node becomes `applied`.
 */
export function deriveMastery(
  {
    rigUuid,
    events,
    reviewStates,
    aliases,
    tracks,
  }: {
    rigUuid: string;
    events: readonly LedgerEvent[];
    reviewStates: readonly ReviewStability[];
    aliases: Aliases;
    /** Current, active nodes by canonical id. */
    tracks?: ReadonlyMap<string, NodeTrack> | undefined;
  },
  rules: ProgressRules = PROGRESS_RULES,
): Map<string, MasteryStateValue> {
  const node = (id: string) => aliases.node(rigUuid, id);
  const studied = new Set<string>();
  const readLevels = new Set<string>();
  const correct = new Map<string, Set<string>>();
  const firstRead = new Map<string, number>();
  const applied = new Set<string>();
  for (const event of events) {
    if (event.rigUuid !== rigUuid || !event.nodeId) continue;
    if (event.type === "scenario_graded" && event.data.passed) {
      const boss = node(event.nodeId);
      applied.add(boss);
      const track = tracks?.get(boss)?.trackId;
      if (track !== undefined && tracks !== undefined) {
        for (const [id, info] of tracks) {
          const read = firstRead.get(id);
          if (
            info.trackId === track &&
            info.role !== "boss" &&
            read !== undefined &&
            read < event.id
          )
            applied.add(id);
        }
      }
    }
    if (event.type === "layer_read") {
      if (!firstRead.has(node(event.nodeId))) firstRead.set(node(event.nodeId), event.id);
      studied.add(node(event.nodeId));
      readLevels.add(`${node(event.nodeId)}\0${event.level}`);
    }
    if (event.type === "question_answered" && event.data.correct && event.itemId) {
      const key = `${node(event.nodeId)}\0${event.level}`;
      const items = correct.get(key) ?? new Set<string>();
      items.add(aliases.item(rigUuid, event.itemId));
      correct.set(key, items);
    }
  }
  const checked = new Set<string>();
  for (const [key, items] of correct) {
    if (items.size >= rules.checkedMinCorrect && readLevels.has(key))
      checked.add(key.slice(0, key.indexOf("\0")));
  }
  const mature = new Map<string, Set<string>>();
  for (const state of reviewStates) {
    if (state.stability < rules.matureStabilityDays) continue;
    const id = node(state.nodeId);
    const items = mature.get(id) ?? new Set<string>();
    items.add(aliases.item(rigUuid, state.itemId));
    mature.set(id, items);
  }
  const result = new Map<string, MasteryStateValue>();
  for (const id of new Set([...studied, ...checked, ...mature.keys(), ...applied])) {
    if (applied.has(id)) result.set(id, "applied");
    else if ((mature.get(id)?.size ?? 0) >= rules.retainedMinMature) result.set(id, "retained");
    else if (checked.has(id)) result.set(id, "checked");
    else if (studied.has(id)) result.set(id, "studied");
  }
  return result;
}
