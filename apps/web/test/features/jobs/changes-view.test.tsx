import type { JobChanges } from "@learn-rig/contract";
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { id, jobFixture } from "./fixtures.js";

vi.mock("../../../src/features/jobs/stream.js", () => ({
  readJobEvents: async () => [],
  useJobStream: () => ({ events: [], connection: "closed", send() {}, resize() {} }),
}));
const alternate = "01ARZ3NDEKTSV4RRFFQ69G5FAW";
const jobPath = `/api/jobs/${id}`;
const sha = "a".repeat(40);
const commit = { sha, scope: "node:lesson", committedAt: 10 };
const data: JobChanges = {
  jobId: id,
  rig: { uuid: rig.uuid, id: rig.id },
  totals: { commits: 1, files: 1, additions: 1, deletions: 1 },
  commits: [
    {
      ...commit,
      seq: 1,
      state: "present",
      onBranch: true,
      subject: "Review lesson",
      truncated: false,
      files: [
        {
          path: "nodes/lesson/L0.md",
          oldPath: null,
          change: "modified",
          binary: false,
          additions: 1,
          deletions: 1,
          truncated: false,
          hunks: [
            {
              header: "@@ -1 +1 @@",
              oldStart: 1,
              newStart: 1,
              lines: [
                { kind: "del", text: "status: draft" },
                { kind: "add", text: "status: reviewed" },
              ],
            },
          ],
        },
      ],
    },
  ],
};

function serveChanges({
  state = "present",
  onBranch = true,
  running = false,
  missingRig = false,
  conflict = false,
  revertFails = false,
}: {
  state?: "present" | "missing";
  onBranch?: boolean;
  running?: boolean;
  missingRig?: boolean;
  conflict?: boolean;
  revertFails?: boolean;
} = {}) {
  let job = jobFixture({
    origin: "cli",
    status: running ? "running" : "succeeded",
    commits: [commit],
    decision: "pending",
  });
  const reverted = {
    ...job,
    id: alternate,
    args: { job: id },
    op: "revert",
    commits: [],
    decision: null,
  };
  return fakeApi((url, init) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname === jobPath) return Response.json(job);
    if (url.pathname === `${jobPath}/changes`) {
      if (missingRig)
        return Response.json(
          { error: { code: "rig_unavailable", message: "Missing rig" } },
          { status: 409 },
        );
      return Response.json({
        ...data,
        commits: data.commits.map((commit) => ({ ...commit, state, onBranch })),
      });
    }
    if (url.pathname === `${jobPath}/ack` && init.method === "POST") {
      job = { ...job, decision: "kept" };
      if (conflict)
        return Response.json(
          { error: { code: "not_pending", message: "Already decided" } },
          { status: 409 },
        );
      return Response.json(job);
    }
    if (url.pathname === `${jobPath}/revert` && init.method === "POST") {
      return Response.json({ ...reverted, status: "running" }, { status: 202 });
    }
    if (url.pathname === `/api/jobs/${alternate}`) {
      if (revertFails) return Response.json({ ...reverted, status: "failed", exitCode: 3 });
      job = { ...job, decision: "reverted", revertJobId: alternate };
      return Response.json(reverted);
    }
    return new Response(null, { status: 404 });
  });
}

it("shows changes while running and hides decision controls", async () => {
  serveChanges({ running: true });
  renderShell(`/activity/${id}`);
  // The files are in a closed section that says how much changed.
  const hint = await screen.findByText("1 commit · 1 file · +1 −1");
  expect(screen.queryByText("+ status: reviewed")).toBeNull();
  fireEvent.click(hint.closest("summary") as HTMLElement);
  expect(await screen.findByText("+ status: reviewed")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Keep" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
});

it.each([false, true])("displays the updated Keep decision with conflict=%s", async (conflict) => {
  const request = serveChanges({ conflict });
  renderShell(`/activity/${id}`);
  fireEvent.click(await screen.findByRole("button", { name: "Keep" }));
  expect(await screen.findByText("Changes kept")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  expect(
    request.mock.calls.some(
      ([url, init]) => url.pathname.endsWith("/ack") && init.method === "POST",
    ),
  ).toBe(true);
  if (conflict)
    expect(request.mock.calls.filter(([url]) => url.pathname === jobPath).length).toBeGreaterThan(
      1,
    );
});

it.each([false, true])("tracks a confirmed revert with failure=%s", async (revertFails) => {
  serveChanges({ revertFails });
  renderShell(`/activity/${id}`);
  await screen.findByText("1 commit · 1 file · +1 −1");
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  const dialog = screen.getByRole("dialog", { name: "Undo these changes?" });
  expect(within(dialog).getByText(/files have not changed/)).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm undo" }));
  if (revertFails) {
    expect(await screen.findByText("Could not undo these changes.")).toBeTruthy();
    expect(screen.getByText(/Check that Git/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open task" }).getAttribute("href")).toBe(
      `/activity/${alternate}`,
    );
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Undo" }).disabled).toBe(false);
  } else {
    expect(await screen.findByText("Changes undone", { exact: false })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open task" }).getAttribute("href")).toBe(
      `/activity/${alternate}`,
    );
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  }
});

it.each([
  ["missing", true],
  ["present", false],
] as const)("disables revert for state %s onBranch=%s", async (state, onBranch) => {
  serveChanges({ state, onBranch });
  renderShell(`/activity/${id}`);
  expect(await screen.findByText(/Undo is unavailable because/)).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Undo" }).disabled).toBe(true);
});
it("links to the library when the rig is unavailable", async () => {
  serveChanges({ missingRig: true });
  renderShell(`/activity/${id}`);
  expect(await screen.findByText(/Open the course folder from Home/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Open Home" }).getAttribute("href")).toBe("/");
});
