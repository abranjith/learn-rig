import { expect, it } from "vitest";
import { loggedRequests } from "../../src/index.js";

it("reads the requests of lessons that could not be written from the problems of a build", () => {
  const problem = { scope: "node:soil/L1", node: "soil", code: "failed", message: "It failed." };
  const site = { site: "new.example", reason: "Prices" };
  const page = { page: "https://new.example/a", reason: "A drawing" };
  expect(
    loggedRequests([
      { ...problem, level: "L1", siteRequests: [site, page] },
      { ...problem, level: "L2" },
      // A challenge has no depth, so there is no lesson to name.
      { ...problem, siteRequests: [site] },
    ]),
  ).toEqual([
    { node: "soil", depth: "L1", ...site },
    { node: "soil", depth: "L1", ...page },
  ]);
  expect(loggedRequests([])).toEqual([]);
});
