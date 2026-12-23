import { fireEvent, screen, waitFor } from "@testing-library/react";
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

it("starts approval, stores the job in the URL and cancels a running job", async () => {
  const fetcher = fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname.endsWith("/cancel")) return Response.json({ ...job, status: "cancelled" });
    if (url.pathname.includes("/api/jobs")) return Response.json(job);
    return Response.json(proposed);
  });
  const { router } = renderShell(`/courses/${rig.uuid}/tools`);
  fireEvent.click(await screen.findByRole("button", { name: "Approve outline" }));
  await waitFor(() => expect(router.state.location.search).toBe(`?job=${jobId}`));
  expect(
    fetcher.mock.calls.find(
      ([url, init]) => url.pathname === "/api/jobs" && init.method === "POST",
    )?.[1].body,
  ).toBe(JSON.stringify({ op: "approve", rig: rig.uuid, args: {} }));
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

it("validates and trims a revision note, and keeps it editable after a busy response", async () => {
  const fetcher = fakeApi((url, init) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname === "/api/jobs") {
      return init.method === "POST"
        ? Response.json({ error: { code: "rig_busy", message: "busy" } }, { status: 409 })
        : Response.json([]);
    }
    return Response.json(proposed);
  });
  renderShell(`/courses/${rig.uuid}/tools`);
  fireEvent.click(await screen.findByRole("button", { name: "Change outline" }));
  const submit = screen.getByRole<HTMLButtonElement>("button", { name: "Request changes" });
  expect(submit.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("What should change?"), {
    target: { value: "  Add a topic  " },
  });
  fireEvent.click(submit);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(submit.disabled).toBe(false);
  expect(
    fetcher.mock.calls.find(
      ([url, init]) => url.pathname === "/api/jobs" && init.method === "POST",
    )?.[1].body,
  ).toBe(JSON.stringify({ op: "revise", rig: rig.uuid, args: { note: "Add a topic" } }));
});
