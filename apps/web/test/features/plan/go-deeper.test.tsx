import type { OpenWebName } from "@learn-rig/contract";
import { openWebNamesDigest } from "@learn-rig/contract";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { chaptersToPlan, openDepths } from "../../../src/features/course/depth-plan.js";
import { lesson } from "../../../src/routes/paths.js";
import {
  deeperDetail,
  detail,
  fakeApi,
  layer,
  node,
  rig,
  settings,
} from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { id, jobFixture } from "../jobs/fixtures.js";

const names: OpenWebName[] = [{ kind: "course", id: "sample-topics", name: "Sample topics" }];

function setup({
  path = `/courses/${rig.uuid}/tools`,
  course = detail,
  isPrivate = false,
  answer,
}: {
  path?: string;
  course?: unknown;
  isPrivate?: boolean;
  answer?: () => Response;
} = {}) {
  const job = jobFixture({ op: "revise", status: "running", exitCode: null, endedAt: null });
  const request = fakeApi((url, init) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname.endsWith("/open-web-names"))
      return Response.json({ private: isPrivate, names: isPrivate ? names : [] });
    if (url.pathname === "/api/jobs")
      return init.method === "POST"
        ? (answer?.() ?? Response.json(job, { status: 202 }))
        : Response.json([]);
    if (url.pathname === `/api/jobs/${id}`) return Response.json(job);
    if (url.pathname.endsWith("/flags")) return Response.json([]);
    if (url.pathname.includes("/layers/")) return Response.json(layer);
    if (url.pathname.includes("/nodes/")) return Response.json(node);
    if (url.pathname.endsWith("/plan")) return new Response(null, { status: 500 });
    return Response.json(course);
  });
  const posted = (suffix: string) =>
    request.mock.calls
      .filter(([url, init]) => init.method === "POST" && url.pathname.endsWith(suffix))
      .map(([, init]) => JSON.parse(String(init.body)));
  return { ...renderShell(path), posted };
}
const deeper = () => screen.findByRole("dialog", { name: "Go deeper" });
const submit = () => screen.findByRole<HTMLButtonElement>("button", { name: "Plan these changes" });

describe("chaptersToPlan", () => {
  it.each([
    ["an uncovered depth", detail, { level: "L1" }, ["track-one"]],
    ["one topic", detail, { level: "L1", node: "first-topic" }, ["track-one"]],
    ["another chapter", detail, { level: "L1", tracks: ["other"] }, []],
    ["another topic", detail, { level: "L1", node: "other" }, []],
    ["written lessons", detail, { level: "L0" }, []],
    ["comparisons", detail, { level: "L1", bridgesOnly: true }, []],
    ["a covered depth", deeperDetail, { level: "L1" }, []],
    ["a course without parts", { ...detail, phases: [] }, { level: "L1" }, []],
    [
      "a draft",
      { ...detail, curriculum: { ...detail.curriculum, status: "proposed" as const } },
      { level: "L1" },
      [],
    ],
  ])("for %s", (_name, course, scope, expected) => {
    expect(chaptersToPlan(course, scope)).toEqual(expected);
  });

  it("knows which depths a chapter can still get", () => {
    expect(openDepths(detail, "track-one")).toEqual(["L0", "L1"]);
    expect(openDepths(deeperDetail, "track-one")).toEqual(["L0"]);
  });
});

describe("planning a depth from the reader", () => {
  it("opens the dialog filled in, and shows the plan while it is prepared", async () => {
    const { posted, router } = setup({ path: lesson(rig.uuid, node.id, "L0") });
    fireEvent.click(await screen.findByRole("button", { name: "Plan Explore" }));
    const dialog = within(await deeper());
    expect(dialog.getByRole("checkbox", { name: "First track" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(dialog.getByRole("combobox", { name: "Depth" }).textContent).toBe("Explore");
    await waitFor(async () => expect((await submit()).disabled).toBe(false));
    fireEvent.click(await submit());
    await waitFor(() => expect(router.state.location.pathname).toBe(`/courses/${rig.uuid}/plan`));
    expect(router.state.location.search).toContain(id);
    expect(posted("/api/jobs")).toEqual([
      { op: "revise", rig: rig.uuid, args: { deepen: { tracks: ["track-one"], to: "L1" } } },
    ]);
  });

  it("writes a covered depth at once", async () => {
    setup({ path: lesson(rig.uuid, node.id, "L0"), course: deeperDetail });
    expect(await screen.findByRole("button", { name: "Write Explore" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Plan Explore" })).toBeNull();
  });
});

describe("the dialog", () => {
  const open = async (options = {}) => {
    const view = setup({ path: lesson(rig.uuid, node.id, "L0"), ...options });
    fireEvent.click(await screen.findByRole("button", { name: "Plan Explore" }));
    return { ...view, dialog: within(await deeper()) };
  };

  it("shares names of a private course only after they are shown", async () => {
    const { dialog, posted } = await open({ isPrivate: true });
    expect(await dialog.findByRole("checkbox", { name: /Sample topics/ })).toBeTruthy();
    expect(posted("/open-web-names")).toEqual([
      { op: "revise", args: { deepen: { tracks: ["track-one"], to: "L1" } } },
    ]);
    fireEvent.click(await submit());
    await waitFor(() => expect(posted("/api/jobs")).toHaveLength(1));
    expect(posted("/api/jobs")[0].args.shareNames).toBe(await openWebNamesDigest(names));
  });

  it("asks for no names when the web is switched off", async () => {
    const { dialog, posted } = await open({ isPrivate: true });
    await dialog.findByRole("checkbox", { name: /Sample topics/ });
    fireEvent.click(dialog.getByRole("checkbox", { name: "Search the web for good sources" }));
    expect(dialog.queryByRole("checkbox", { name: /Sample topics/ })).toBeNull();
    fireEvent.click(await submit());
    await waitFor(() => expect(posted("/api/jobs")).toHaveLength(1));
    expect(posted("/api/jobs")[0].args).toEqual({
      deepen: { tracks: ["track-one"], to: "L1" },
      noResearch: true,
    });
  });

  it("needs a chapter", async () => {
    const { dialog } = await open();
    fireEvent.click(dialog.getByRole("checkbox", { name: "First track" }));
    expect((await submit()).disabled).toBe(true);
  });

  it("says when the depth is planned already", async () => {
    const issues = [{ path: "args.deepen", message: "private", code: "plan.depth.covered" }];
    const { dialog } = await open({
      answer: () =>
        Response.json(
          { error: { code: "plan_edit_refused", message: "private", issues } },
          { status: 409 },
        ),
    });
    await waitFor(async () => expect((await submit()).disabled).toBe(false));
    fireEvent.click(await submit());
    expect((await dialog.findByRole("alert")).textContent).toBe(
      "These chapters already have that depth, or it waits in your changes.",
    );
  });
});

describe("Go deeper in Course tools", () => {
  const openTool = async (level: string) => {
    fireEvent.click(await screen.findByRole("button", { name: "Go deeper" }));
    const dialog = within(await deeper());
    fireEvent.keyDown(dialog.getByRole("combobox", { name: "Depth" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: level }));
    return dialog;
  };

  it("plans a depth the course doesn't have", async () => {
    const { posted } = setup();
    const dialog = await openTool("Explore");
    expect(dialog.getByRole("status").textContent).toContain("Explore isn't part of this course");
    fireEvent.click(dialog.getByRole("button", { name: "Plan Explore" }));
    expect(posted("/api/jobs")).toEqual([]);
    expect(await submit()).toBeTruthy();
    expect(within(await deeper()).getByRole("combobox", { name: "Depth" }).textContent).toBe(
      "Explore",
    );
  });

  it("starts a covered depth at once", async () => {
    const { posted } = setup({ course: deeperDetail });
    const dialog = await openTool("Explore");
    fireEvent.click(dialog.getByRole("button", { name: "Go deeper" }));
    await waitFor(() => expect(posted("/api/jobs")).toHaveLength(1));
    expect(posted("/api/jobs")[0]).toMatchObject({ op: "author", args: { level: "L1" } });
  });
});

describe("the plan card in Course tools", () => {
  it("leads to changes that wait", async () => {
    setup({ course: { ...detail, hasPendingChangeSet: true } });
    const link = await screen.findByRole("link", { name: "Review changes" });
    expect(link.getAttribute("href")).toBe(`/courses/${rig.uuid}/plan`);
    expect(screen.getByText("Changes are waiting for your review.")).toBeTruthy();
  });
});
