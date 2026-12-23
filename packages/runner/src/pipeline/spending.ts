/** One limit shared by several jobs. A task reserves its whole budget before it starts. */
export interface SpendingLimit {
  /** False when the amount doesn't fit beside what is spent and reserved. */
  reserve(amount: number): boolean;
  settle(reserved: number, spent: number): void;
  readonly spent: number;
}

/** Sums of cents in floating point may be off by less than this. */
const ROUNDING = 1e-9;

export function createSpendingLimit(max: number): SpendingLimit {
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
    get spent() {
      return spent;
    },
  };
}
