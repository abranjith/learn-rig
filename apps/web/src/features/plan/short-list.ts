import { planCopy as copy } from "../../copy/plan.js";

const MAX_NAMES = 3;
/** "a, b, c and 2 more". */
export function shortList(names: readonly string[]): string {
  const shown = names.slice(0, MAX_NAMES).join(", ");
  return names.length > MAX_NAMES ? copy.andMore(shown, names.length - MAX_NAMES) : shown;
}
