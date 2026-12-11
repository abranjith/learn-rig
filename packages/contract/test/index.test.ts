import { describe, expect, it } from "vitest";
import { CONTRACT_VERSION, RIG_MANIFEST_FILE } from "../src/index.js";

describe("CONTRACT_VERSION", () => {
  it("is a semantic version string", () => {
    expect(CONTRACT_VERSION).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  });
});

describe("RIG_MANIFEST_FILE", () => {
  it("is a bare file name", () => {
    expect(RIG_MANIFEST_FILE).toMatch(/^[\w.-]+$/);
  });
});
