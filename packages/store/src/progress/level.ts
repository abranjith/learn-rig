import { PROGRESS_RULES } from "./rules.js";

const start = (level: number, step: number) => step * level * (level - 1);

/** Pure: level L starts at `step · L · (L − 1)` XP (100, 300, 600, 1,000 … with step 50). */
export function levelFor(
  xp: number,
  step: number = PROGRESS_RULES.levelStepXp,
): { level: number; levelStartXp: number; nextLevelXp: number } {
  const total = Math.max(0, Math.floor(xp));
  // Solve step · L · (L − 1) ≤ xp, then correct for floating-point error at the boundaries.
  let level = Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * total) / step)) / 2));
  while (start(level + 1, step) <= total) level++;
  while (level > 1 && start(level, step) > total) level--;
  return { level, levelStartXp: start(level, step), nextLevelXp: start(level + 1, step) };
}
