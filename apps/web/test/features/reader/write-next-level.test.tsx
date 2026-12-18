import type { NodeDetail } from "@learn-rig/contract";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { readerPath } from "../../../src/features/rig-home/topic-list.js";
import { detail, fakeApi, layer, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { id, jobFixture } from "../jobs/fixtures.js";

function setup({
  role = "concept",
  approved = true,
  declared = true,
  written = false,
  fail = false,
}: {
  role?: NodeDetail["role"];
  approved?: boolean;
  declared?: boolean;
  written?: boolean;
  fail?: boolean;
} = {}) {
  let authored = false;
  localStorage.setItem("learn-rig.reader-mode", "scroll");
  const fetcher = fakeApi((url, init) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname === "/api/jobs" && init.method === "POST") {
      authored = !fail;
      return Response.json(
        jobFixture({ op: "author", status: fail ? "failed" : "succeeded", exitCode: fail ? 3 : 0 }),
      );
    }
    if (url.pathname === "/api/jobs") return Response.json([]);
    if (url.pathname === `/api/jobs/${id}`)
      return Response.json(jobFixture({ op: "author", status: fail ? "failed" : "succeeded" }));
    if (url.pathname.includes("/layers/")) return Response.json(layer);
    if (url.pathname.includes("/nodes/")) {
      return Response.json({
        ...node,
        role,
        layers:
          written || authored
            ? [...node.layers, { ...node.layers[0], level: 1, levelId: "L1" }]
            : node.layers,
      });
    }
    return Response.json({
      ...detail,
      manifest: {
        ...detail.manifest,
        levels: declared ? detail.manifest.levels : detail.manifest.levels.slice(0, 1),
      },
      curriculum: { ...detail.curriculum, status: approved ? "approved" : "proposed" },
    });
  });
  const { router } = renderShell(readerPath(rig.uuid, node.id, "L0"));
  return { router, fetcher };
}

it("starts author for the next declared level and opens it after success", async () => {
  const { router, fetcher } = setup();
  fireEvent.click(await screen.findByRole("button", { name: "Write Explore for this concept" }));
  const dialog = within(screen.getByRole("dialog", { name: "Write Explore for this concept" }));
  expect(dialog.getByText(/uses your plan's quota/)).toBeTruthy();
  expect(dialog.getByRole("button", { name: "Advanced" })).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Start job" }));
  await waitFor(() =>
    expect(router.state.location.pathname).toBe(readerPath(rig.uuid, node.id, "L1")),
  );
  const request = fetcher.mock.calls.find(
    ([url, init]) => url.pathname === "/api/jobs" && init.method === "POST",
  );
  expect(JSON.parse(String(request?.[1].body))).toMatchObject({
    op: "author",
    args: { level: "L1", node: node.id },
  });
  expect(await screen.findByRole("heading", { name: "L1 · Explore" })).toBeTruthy();
});

it("keeps the reader open and shows the failed job's command and link", async () => {
  const { router } = setup({ fail: true });
  fireEvent.click(await screen.findByRole("button", { name: "Write Explore for this concept" }));
  fireEvent.click(screen.getByRole("button", { name: "Start job" }));
  expect(await screen.findByText(/A prerequisite is missing/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Open job" }).getAttribute("href")).toBe(`/jobs/${id}`);
  expect(router.state.location.pathname).toBe(readerPath(rig.uuid, node.id, "L0"));
});

it.each([
  { role: "overview" },
  { role: "boss" },
  { approved: false },
  { declared: false },
  { written: true },
] as const)("suppresses the author hand-off with %j", async (options) => {
  setup(options);
  expect(await screen.findByRole("heading", { level: 1, name: node.title })).toBeTruthy();
  if (!("role" in options && options.role === "boss"))
    await screen.findByRole("heading", { name: "L0 · Start" });
  expect(screen.queryByRole("button", { name: /Write .* for this concept/ })).toBeNull();
});
