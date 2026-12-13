import { monotonicFactory } from "ulid";

/** A clock in milliseconds since the epoch; injected so tests are deterministic. */
export type Clock = () => number;

/**
 * Job ids are ULIDs (data_model.md: job id): 26 characters that sort in creation order, also
 * within one millisecond (monotonic).
 */
export function createJobIdFactory(clock: Clock = Date.now): () => string {
  const next = monotonicFactory();
  return () => next(clock());
}
