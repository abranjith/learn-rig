import {
  MASTERY_STATES,
  type MasteryCounts,
  type MasteryStateValue,
  type ProgressSummary,
} from "@learn-rig/contract";
import type { LearnerDatabase } from "../db/open.js";
import { learningDay } from "../ledger/append.js";
import { readProgressEvents } from "../ledger/events.js";
import { reviewStates } from "../review/state.js";
import { loadAliases } from "./aliases.js";
import { levelFor } from "./level.js";
import { deriveMastery, type NodeTrack } from "./mastery.js";
import { deriveStreak } from "./streak.js";
import { deriveXp } from "./xp.js";

/** XP, level and streak, derived from the whole ledger. */
export function progressSummary(database: LearnerDatabase, now: number): ProgressSummary {
  const aliases = loadAliases(database);
  const { events } = readProgressEvents(database);
  const xp = deriveXp(events, aliases);
  return {
    xp,
    ...levelFor(xp),
    streak: deriveStreak(events, learningDay(database, now), aliases),
  };
}

export function emptyMasteryCounts(): MasteryCounts {
  return { unseen: 0, studied: 0, checked: 0, retained: 0, applied: 0 };
}

/**
 * The mastery state of one rig's nodes. With `activeNodes` (the loaded curriculum), every active
 * node is listed and counted; otherwise only the nodes the ledger knows about. `tracks` (also
 * from the curriculum) lets a passed boss make its track's studied nodes `applied`.
 */
export function rigMastery(
  database: LearnerDatabase,
  rigUuid: string,
  activeNodes?: readonly string[],
  tracks?: ReadonlyMap<string, NodeTrack>,
): { nodes: Record<string, MasteryStateValue>; counts: MasteryCounts } {
  const aliases = loadAliases(database, rigUuid);
  const states = deriveMastery({
    rigUuid,
    events: readProgressEvents(database, { rigUuid }).events,
    reviewStates: reviewStates(database, rigUuid),
    aliases,
    tracks,
  });
  const ids = activeNodes ?? [...states.keys()];
  const nodes: Record<string, MasteryStateValue> = {};
  const counts = emptyMasteryCounts();
  for (const id of ids) {
    const state = states.get(id) ?? "unseen";
    nodes[id] = state;
    counts[state]++;
  }
  return { nodes, counts };
}

export interface ProfileRigInput {
  uuid: string;
  humanId: string;
  title: string;
  availability: "available" | "invalid" | "incompatible" | "missing" | "unregistered";
  /** Active node ids, when the rig is loaded. */
  activeNodes?: readonly string[] | undefined;
  /** Active nodes' tracks and roles, when the rig is loaded. */
  tracks?: ReadonlyMap<string, NodeTrack> | undefined;
}

/**
 * Per-rig progress for the profile: every available rig, plus any other rig the learner has
 * history with (its history is kept when the folder goes missing).
 */
export function profileRigs(database: LearnerDatabase, rigs: readonly ProfileRigInput[]) {
  const withHistory = new Set(
    database.sqlite
      .prepare<[], { rigUuid: string }>(
        "SELECT DISTINCT rig_uuid AS rigUuid FROM progress_event WHERE rig_uuid IS NOT NULL",
      )
      .all()
      .map(({ rigUuid }) => rigUuid),
  );
  return rigs
    .filter(({ uuid, availability }) => availability === "available" || withHistory.has(uuid))
    .map((rig) => {
      const { counts } = rigMastery(database, rig.uuid, rig.activeNodes, rig.tracks);
      return {
        uuid: rig.uuid,
        humanId: rig.humanId,
        title: rig.title,
        availability: rig.availability,
        nodes: MASTERY_STATES.reduce((sum, state) => sum + counts[state], 0),
        mastery: counts,
        reviewItems: reviewStates(database, rig.uuid).length,
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title) || a.uuid.localeCompare(b.uuid));
}
