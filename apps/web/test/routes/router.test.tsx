import { waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { detail, fakeApi, layer, node, settings } from "../support/fake-api.js";
import { renderShell } from "../support/render.js";

it.each([
  ["/rigs/aws/nodes/vpc/L1?x=1#bridge", "/courses/aws/topics/vpc/1?x=1#bridge"],
  ["/today", "/review"],
  ["/profile", "/journey"],
  ["/jobs/abc", "/activity/abc"],
  ["/rigs/aws/collection", "/journey?course=aws#stickers"],
])("replaces %s", async (path, next) => {
  fakeApi((url) =>
    Response.json(
      url.pathname.endsWith("/settings")
        ? settings
        : url.pathname.includes("/layers/")
          ? layer
          : url.pathname.includes("/nodes/")
            ? { ...node, canonicalId: "vpc", requestedId: "vpc" }
            : detail,
    ),
  );
  const { router, findByRole } = renderShell(path);
  if (next.includes("/topics/")) await findByRole("heading", { name: node.title, level: 1 });
  await waitFor(() => {
    const { pathname, search, hash } = router.state.location;
    expect(pathname + search + hash).toBe(next);
  });
  expect(router.state.historyAction).toBe("REPLACE");
});
it("keeps legacy links in the redirect table", () => {
  for (const [file, text] of Object.entries(
    import.meta.glob("../../src/**/*.{ts,tsx}", { eager: true, query: "?raw", import: "default" }),
  ))
    if (!file.endsWith("/legacy.ts"))
      expect(text, file).not.toMatch(/["'`]\/(rigs\/|jobs|today|profile)/);
});
it.each(["-1", "L1", "10", "bad"])("rejects invalid depth %s", async (depth) => {
  fakeApi((url) =>
    Response.json(
      url.pathname.endsWith("/settings")
        ? settings
        : url.pathname.includes("/nodes/")
          ? { ...node, canonicalId: "vpc", requestedId: "vpc" }
          : detail,
    ),
  );
  const view = renderShell(`/courses/aws/topics/vpc/${depth}`);
  expect(await view.findByRole("heading", { name: "Lesson not found" })).toBeTruthy();
});
