import { MIN_ATTEMPT_BUDGET_USD } from "./context.js";

/** One limit shared by several jobs. A task reserves its whole budget before it starts. */
export interface SpendingLimit {
  /** False when the amount doesn't fit beside what is spent and reserved. */
  reserve(amount: number): boolean;
  settle(reserved: number, spent: number): void;
  /** The budget a task gets instead of `amount`, for a limit that is used up to its end. */
  fit?(amount: number): number;
  readonly spent: number;
}

/** Sums of cents in floating point may be off by less than this. */
const ROUNDING = 1e-9;

/**
 * With `shrink`, a task that runs alone gets what is left when its whole budget doesn't fit, so a
 * small limit still starts the work and is used to its end. While other tasks run, a task waits for
 * them: they may use less than they reserved.
 */
export function createSpendingLimit(
  max: number,
  options: { readonly shrink?: boolean } = {},
): SpendingLimit {
  let spent = 0;
  let held = 0;
  return {
    reserve(amount) {
      if (spent + held + amount > max + ROUNDING) return false;
      held += amount;
      return true;
    },
    settle(reserved, used) {
      held -= reserved;
      spent += used;
    },
    ...(options.shrink === true
      ? {
          fit(amount: number) {
            const left = max - spent;
            return held > ROUNDING || left < MIN_ATTEMPT_BUDGET_USD
              ? amount
              : Math.min(amount, left);
          },
        }
      : {}),
    get spent() {
      return spent;
    },
  };
}
