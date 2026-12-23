import { setTimeout as delay } from "node:timers/promises";

export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

const LONGEST_SLEEP_MS = 30_000;

/** Sleeps, and returns early instead of throwing when the signal fires. */
export const realSleep: Sleep = async (ms, signal) => {
  await delay(ms, undefined, signal ? { signal } : {}).catch((cause) => {
    if (signal?.aborted !== true) throw cause;
  });
};

/**
 * Waits for a clock time, looking at the clock again after at most 30 seconds. A computer that
 * slept past the time goes on at once.
 */
export async function waitUntil(
  time: number,
  { clock, sleep, signal }: { clock: () => Date; sleep: Sleep; signal?: AbortSignal | undefined },
): Promise<void> {
  while (signal?.aborted !== true) {
    const left = time - clock().getTime();
    if (left <= 0) return;
    await sleep(Math.min(left, LONGEST_SLEEP_MS), signal);
  }
}
