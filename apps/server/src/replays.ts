import type { Clock } from "@learn-rig/store";

interface Replay {
  rigUuid: string;
  nodeId: string;
  level: number;
  itemIds: readonly string[];
}
/** A short-lived allowlist. Answers and scores live in the ledger. */
export function createReplayRegistry({
  clock,
  newId,
  ttlMs = 6 * 3600000,
  max = 100,
}: {
  clock: Clock;
  newId: () => string;
  ttlMs?: number;
  max?: number;
}) {
  const sessions = new Map<string, Replay & { expires: number }>();
  return {
    open(replay: Replay) {
      const id = newId();
      sessions.set(id, { ...replay, expires: clock() + ttlMs });
      const oldest = sessions.keys().next().value;
      if (sessions.size > max && oldest !== undefined) sessions.delete(oldest);
      return id;
    },
    get(id: string) {
      const entry = sessions.get(id);
      if (entry && clock() >= entry.expires) {
        sessions.delete(id);
        return undefined;
      }
      return entry;
    },
    close(id: string) {
      sessions.delete(id);
    },
  };
}
