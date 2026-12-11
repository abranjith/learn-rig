import { describe, expect, it } from "vitest";
import { packageName } from "../src/index.js";

describe("@learn-rig/server", () => {
  it("exports its package name", () => {
    expect(packageName).toBe("@learn-rig/server");
  });
});
