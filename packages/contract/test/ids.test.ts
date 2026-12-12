import { describe, expect, it } from "vitest";
import {
  contentHashSchema,
  contentIdSchema,
  hostnameSchema,
  humanIdSchema,
  levelId,
  levelIdSchema,
  levelIndex,
  rigUuidSchema,
  semverRangeSchema,
  timestampSchema,
  ulidSchema,
} from "../src/index.js";

describe("contentIdSchema", () => {
  it.each(["a", "vpc-basics", "l0-b2", "0", "a1-b2-c3", "x".repeat(128)])("accepts %s", (id) => {
    expect(contentIdSchema.safeParse(id).success).toBe(true);
  });

  it.each([
    ["leading hyphen", "-a"],
    ["trailing hyphen", "a-"],
    ["double hyphen", "a--b"],
    ["uppercase", "A"],
    ["slash", "a/b"],
    ["traversal", "../x"],
    ["space", "a b"],
    ["underscore", "a_b"],
    ["dot", "a.b"],
    ["empty", ""],
    ["129 characters", "x".repeat(129)],
    ["URL", "https://x"],
  ])("rejects %s", (_name, id) => {
    expect(contentIdSchema.safeParse(id).success).toBe(false);
  });
});

describe("humanIdSchema", () => {
  it("caps rig ids at 64 characters", () => {
    expect(humanIdSchema.safeParse("x".repeat(64)).success).toBe(true);
    expect(humanIdSchema.safeParse("x".repeat(65)).success).toBe(false);
  });
});

describe("levels", () => {
  it.each([
    ["L0", 0],
    ["L1", 1],
    ["L4", 4],
  ])("maps %s to %i and back", (id, index) => {
    expect(levelIndex(id)).toBe(index);
    expect(levelId(index)).toBe(id);
    expect(levelIdSchema.safeParse(id).success).toBe(true);
  });

  it.each(["L5", "l0", "0", "L", "L01", ""])("rejects %j", (id) => {
    expect(levelIndex(id)).toBeUndefined();
    expect(levelIdSchema.safeParse(id).success).toBe(false);
  });
});

describe("hostnameSchema", () => {
  it.each(["docs.example.com", "a.io", "x-y.example.co.uk"])("accepts %s", (host) => {
    expect(hostnameSchema.safeParse(host).success).toBe(true);
  });

  it.each([
    "https://x.com",
    "x.com/path",
    "x.com:443",
    "*.x.com",
    "localhost",
    "Docs.Example.com",
    "user@x.com",
    "x..com",
    "-x.com",
    "127.0.0.1",
  ])("rejects %s", (host) => {
    expect(hostnameSchema.safeParse(host).success).toBe(false);
  });
});

describe("other formats", () => {
  it("accepts only lowercase canonical uuids", () => {
    expect(rigUuidSchema.safeParse("72b1b4b8-a232-4270-87ad-a64eb202e625").success).toBe(true);
    expect(rigUuidSchema.safeParse("72B1B4B8-A232-4270-87AD-A64EB202E625").success).toBe(false);
    expect(rigUuidSchema.safeParse("72b1b4b8a2324270").success).toBe(false);
  });

  it("accepts sha256 hashes only", () => {
    expect(contentHashSchema.safeParse(`sha256:${"a".repeat(64)}`).success).toBe(true);
    expect(contentHashSchema.safeParse(`sha256:${"A".repeat(64)}`).success).toBe(false);
    expect(contentHashSchema.safeParse(`md5:${"a".repeat(32)}`).success).toBe(false);
  });

  it("accepts ULIDs", () => {
    expect(ulidSchema.safeParse("01JF8Z6Q3W9XK2M4N5P6R7S8T9").success).toBe(true);
    expect(ulidSchema.safeParse("01JF8Z6Q3W9XK2M4N5P6R7S8TU").success).toBe(false); // U is not Crockford
    expect(ulidSchema.safeParse("short").success).toBe(false);
  });

  it("accepts UTC timestamps", () => {
    expect(timestampSchema.safeParse("2026-12-11T09:30:00Z").success).toBe(true);
    expect(timestampSchema.safeParse("2026-12-11").success).toBe(false);
  });

  it("accepts semver ranges", () => {
    expect(semverRangeSchema.safeParse("^1.0.0").success).toBe(true);
    expect(semverRangeSchema.safeParse(">=1 <2").success).toBe(true);
    expect(semverRangeSchema.safeParse("not a range").success).toBe(false);
  });
});
