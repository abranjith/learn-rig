import { PROGRESS_RULES, RECALLED_RATING } from "../progress/rules.js";

function step(previous: number, rating: number, rules = PROGRESS_RULES) {
  if (rating < RECALLED_RATING) return { combo: 1, hits: 0 };
  return {
    combo: Math.min(rules.maxCombo, 1 + Math.floor(previous / rules.comboStep)),
    hits: previous + 1,
  };
}

export function comboFor(
  previousRatings: readonly number[],
  rating: number,
  rules = PROGRESS_RULES,
) {
  let hits = 0;
  for (
    let i = previousRatings.length - 1;
    i >= 0 && (previousRatings[i] ?? 0) >= RECALLED_RATING;
    i--
  )
    hits++;
  return step(hits, rating, rules);
}

export function runCombos(ratings: readonly number[], rules = PROGRESS_RULES) {
  let bestCombo = 1,
    longestHits = 0,
    hits = 0;
  const combos = ratings.map((rating) => {
    const result = step(hits, rating, rules);
    hits = result.hits;
    bestCombo = Math.max(bestCombo, result.combo);
    longestHits = Math.max(longestHits, hits);
    return result;
  });
  return { combos, bestCombo, longestHits };
}
