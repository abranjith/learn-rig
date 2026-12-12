import semver from "semver";
import { describe, expect, it } from "vitest";
import { getBlockKind, getKind, getPracticeKind, KIND_REGISTRY } from "../../src/index.js";

describe("kind registry", () => {
  it("holds the eleven v1 kinds", () => {
    expect([...KIND_REGISTRY.keys()].sort()).toEqual(
      [
        "analogy",
        "beat",
        "callout",
        "cheatsheet",
        "choice",
        "compare",
        "diagram",
        "flashcard",
        "hunch",
        "prose",
        "scenario",
      ].sort(),
    );
  });

  it("gives every kind a semver version, guidance and a schema", () => {
    for (const kind of KIND_REGISTRY.values()) {
      expect(semver.valid(kind.version), kind.id).toBe(kind.version);
      expect(kind.guidance.length, kind.id).toBeGreaterThan(20);
      const schema = kind.category === "block" ? kind.attributes : kind.payload;
      expect(typeof schema.safeParse, kind.id).toBe("function");
    }
  });

  it("marks exactly the core kinds", () => {
    const core = [...KIND_REGISTRY.values()].filter((k) => k.core).map((k) => k.id);
    expect(core.sort()).toEqual(["beat", "choice", "hunch", "prose"]);
  });

  it("marks reviewable practice kinds", () => {
    expect(getPracticeKind("choice")?.reviewable).toBe(true);
    expect(getPracticeKind("flashcard")?.reviewable).toBe(true);
    expect(getPracticeKind("scenario")?.reviewable).toBe(false);
  });

  it("separates block and practice lookups", () => {
    expect(getBlockKind("beat")?.id).toBe("beat");
    expect(getBlockKind("choice")).toBeUndefined();
    expect(getPracticeKind("beat")).toBeUndefined();
    expect(getKind("nope")).toBeUndefined();
  });

  it("is frozen", () => {
    expect(Object.isFrozen(KIND_REGISTRY)).toBe(true);
    expect(Object.isFrozen(getKind("beat"))).toBe(true);
  });
});
