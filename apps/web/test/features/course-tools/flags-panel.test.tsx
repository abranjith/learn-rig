import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { detail, fakeApi, layer, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const report = {
  id: 12,
  nodeId: node.id,
  target: { type: "beat", level: 0, blockId: "opening" },
  note: "Needs context",
  reason: "unclear",
  createdAt: Date.now(),
  position: 1,
};
const group = {
  nodeId: node.id,
  nodeTitle: node.title,
  level: 0,
  bridgeId: null,
  contentHash: layer.contentHash,
  flags: [report],
};

it("links to the flagged level and removes dismissed reports", async () => {
  let dismissed = false;
  const fetcher = fakeApi((url, init) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (init.method === "DELETE") {
      dismissed = true;
      return Response.json({ id: report.id, dismissed: true });
    }
    if (url.pathname.endsWith("/flags")) return Response.json(dismissed ? [] : [group]);
    return Response.json({ ...detail, curriculum: { ...detail.curriculum, status: "proposed" } });
  });
  renderShell(`/courses/${rig.uuid}/tools`);
  expect(await screen.findByRole("heading", { name: "Reports (1)" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "First topic · Start" }).getAttribute("href")).toContain(
    "/first-topic/0",
  );
  expect(screen.getByText("Step 1")).toBeTruthy();
  expect(screen.getByText("Needs context")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: /Reports/ })).toBeNull());
  expect(
    fetcher.mock.calls.some(
      ([url, init]) => init.method === "DELETE" && url.pathname.endsWith("/flags/12"),
    ),
  ).toBe(true);
});

it("marks the reported beat only in the reader", async () => {
  fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname.endsWith("/flags")) return Response.json([group]);
    if (url.pathname.includes("/layers/")) return Response.json(layer);
    return Response.json(url.pathname.includes("/nodes/") ? node : detail);
  });
  renderShell(`/courses/${rig.uuid}/topics/${node.id}/0`);
  expect(await screen.findByText("Reported")).toBeTruthy();
  expect(screen.getAllByText("Reported")).toHaveLength(1);
  expect(document.querySelector('[data-beat="opening"]')?.textContent).toContain("Reported");
  expect(document.querySelector('[data-beat="closing"]')?.textContent).not.toContain("Reported");
});

it("shows a question flag's subject", async () => {
  const question = {
    ...report,
    id: 13,
    target: { type: "question", level: 0, itemId: "q-one" },
    note: null,
    position: undefined,
    subject: "Which statement is true?",
  };
  fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname.endsWith("/flags")) return Response.json([{ ...group, flags: [question] }]);
    return Response.json({ ...detail, curriculum: { ...detail.curriculum, status: "proposed" } });
  });
  renderShell(`/courses/${rig.uuid}/tools`);
  expect(await screen.findByText("Which statement is true?")).toBeTruthy();
});
