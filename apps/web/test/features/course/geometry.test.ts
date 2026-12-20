import { expect, it } from "vitest";
import { connectorPath } from "../../../src/features/course/geometry.js";

it("rounds and routes in layer coordinates", () => {
  const a = { x: 0.3, y: 0, width: 10, height: 10 },
    b = { ...a, x: 20, y: 20 };
  expect(connectorPath(a, { ...b, y: 0 }, "sequence")).toBe("M 10.5 5 H 20");
  expect(connectorPath(a, b, "sequence")).toBe("M 5.5 10 V 15 H 25 V 20");
  expect(connectorPath(a, b, "prerequisite")).toBe("M 5.5 10 C 5.5 15 25 15 25 20");
  expect(connectorPath({ ...a, width: 0, height: 0 }, b, "sequence")).not.toContain("NaN");
});
