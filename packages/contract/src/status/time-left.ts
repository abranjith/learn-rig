import { z } from "zod";

const count = z.number().int().nonnegative();
export const timeLeftSchema = z.object({
  unit: z.enum(["minutes", "hours"]),
  min: count,
  max: count,
});
export type TimeLeft = z.infer<typeof timeLeftSchema>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const FEWEST = 10;
const LONGEST_GAP = 30 * MINUTE;

const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * How long the rest of a build takes at its own pace, as a range. `finishedAt` holds the working
 * time in milliseconds at which each lesson or challenge was finished, ascending and without the
 * time the build waited. Undefined until there is enough to go by, or when nothing remains.
 */
export function timeLeft({
  finishedAt,
  remaining,
}: {
  readonly finishedAt: readonly number[];
  readonly remaining: number;
}): TimeLeft | undefined {
  if (finishedAt.length < FEWEST || remaining <= 0) return undefined;
  // A computer that slept must not distort the pace.
  const gaps = finishedAt.map((time, index) =>
    Math.min(Math.max(0, time - (finishedAt[index - 1] ?? 0)), LONGEST_GAP),
  );
  const all = mean(gaps);
  const recent = mean(gaps.slice(-FEWEST));
  const min = remaining * Math.min(all, recent) * 0.8;
  const max = remaining * Math.max(all, recent) * 1.25;
  if (max < 5 * MINUTE) return { unit: "minutes", min: 0, max: 5 };
  if (max < 90 * MINUTE) {
    const round = (ms: number) => Math.max(5, Math.round(ms / MINUTE / 5) * 5);
    return { unit: "minutes", min: round(min), max: round(max) };
  }
  const round = (ms: number) => Math.max(1, Math.round(ms / HOUR));
  return { unit: "hours", min: round(min), max: round(max) };
}
