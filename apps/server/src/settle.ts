import { type Clock, type LearnerDatabase, withGameSettlement } from "@learn-rig/store";
import type { ServerLogger } from "./logger.js";
export function settled<T>(
  db: LearnerDatabase,
  clock: Clock,
  logger: ServerLogger,
  write: (fixed: Clock) => T,
) {
  return withGameSettlement(db, clock, write, (error) =>
    logger.error(
      { err: error, types: ["streak_freeze_used", "quest_completed"] },
      "Game settlement failed",
    ),
  ).result;
}
