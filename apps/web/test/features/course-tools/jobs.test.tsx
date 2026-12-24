import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const jobId = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const job = {
  id: jobId,
  op: "approve",
  opVersion: null,
  origin: "shell",
  rigUuid: rig.uuid,
  rigId: rig.id,
  args: {},
  status: "running",
  exitCode: null,
  decision: null,
  decidedAt: null,
  revertJobId: null,
  parentJobId: null,
  startedAt: 100,
  endedAt: null,
  createdAt: 100,
  updatedAt: 100,
  commits: [],
};
const proposed = { ...detail, curriculum: { ...detail.curriculum, status: "proposed" } };

it("follows the task in the URL and cancels it", async () => {
  const fetcher = fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname.endsWith("/cancel")) return Response.json({ ...job, status: "cancelled" });
    if (url.pathname.includes("/api/jobs")) return Response.json(job);
    return Response.json(proposed);
  });
  renderShell(`/courses/${rig.uuid}/tools?job=${jobId}`);
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await screen.findByText(/cancelled/i);
  expect(fetcher.mock.calls.some(([url]) => url.pathname.endsWith("/cancel"))).toBe(true);
});

it("resumes a failed job from the URL and shows the exit code", async () => {
  fakeApi((url) =>
    Response.json(
      url.pathname === "/api/settings"
        ? settings
        : url.pathname.includes("/api/jobs")
          ? { ...job, status: "failed", exitCode: 3 }
          : detail,
    ),
  );
  renderShell(`/courses/${rig.uuid}?job=${jobId}`);
  expect(await screen.findByText(/Exit code 3/)).toBeTruthy();
  expect(screen.getByText(`rig approve ${rig.id}`)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
});
