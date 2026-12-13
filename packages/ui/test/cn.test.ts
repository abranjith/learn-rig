import { describe, expect, it } from "vitest";
import { cn } from "../src/index.ts";

describe("cn", () => {
  it.each([
    [["text-fg", "text-fg-muted"], "text-fg-muted"],
    [["text-sm", "text-fg"], "text-sm text-fg"],
    [["bg-surface", "bg-surface-raised"], "bg-surface-raised"],
    [["bg-surface-raised", "bg-surface"], "bg-surface"],
    [["border-border", "border-border-strong"], "border-border-strong"],
    [["border-2", "border-danger"], "border-2 border-danger"],
    [["ring-ring", "ring-accent"], "ring-accent"],
    [["motion-fast", "motion-slow"], "motion-slow"],
    [["motion-fast", "ease-emphasized"], "motion-fast ease-emphasized"],
    [["ease-standard", "motion-base"], "motion-base"],
    [["animate-pop", "animate-sheen"], "animate-sheen"],
    [["max-w-measure", "max-w-none"], "max-w-none"],
    [["fill-xp", "fill-streak"], "fill-streak"],
    [["text-tier-gold", "text-mastery-applied"], "text-mastery-applied"],
    [["p-2", "p-4"], "p-4"],
  ])("cn(%j) = %s", (inputs, expected) => {
    expect(cn(...inputs)).toBe(expected);
  });

  it("accepts clsx inputs", () => {
    expect(cn("a", false, undefined, null, ["b", { c: true, d: false }])).toBe("a b c");
    expect(cn()).toBe("");
  });
});
