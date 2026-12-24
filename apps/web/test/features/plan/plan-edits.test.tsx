import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  approved,
  build,
  button,
  chapter,
  choose,
  fakeSocket,
  heading,
  ids,
  menuItems,
  openPlan,
  openWithTask,
  part,
  plan,
  planUrl,
  response,
  site,
  status,
  topic,
} from "./fixture.js";

const args = (edit: object) => ({ edits: [edit] });
const withoutSoil = response({
  plan: {
    chapters: [
      chapter("one", [topic("intro", { role: "overview" }), topic("water")]),
      ...plan.chapters.slice(1),
    ],
  },
});
const remove = args({ type: "remove-topic", topic: "soil" });

describe("menus", () => {
  it("offer what a draft allows", async () => {
    openPlan(response());
    await heading();
    expect(await menuItems("Change Chapter one")).toEqual([
      "Move down",
      "Leave out Explore",
      "Remove chapter",
    ]);
    expect(await menuItems("Change Topic soil")).toEqual([
      "Move down",
      "Add a page",
      "Remove topic",
    ]);
    expect(await menuItems("Change Topic intro")).toEqual(["Add a page"]);
    expect(await menuItems("Change part 2")).toEqual(["Move up", "Remove part"]);
    expect(screen.queryByRole("button", { name: "Change Topic trial", hidden: true })).toBeNull();
  });

  it("hide topic edits on an approved course, and parts that have started", async () => {
    const parts = [part("a", { started: true }), part("b"), part("c")];
    openPlan(response({ plan: { ...approved, parts } }));
    await heading();
    expect(screen.queryByRole("button", { name: "Change Chapter one", hidden: true })).toBeNull();
    expect(await menuItems("Change Topic soil")).toEqual(["Add a page"]);
    expect(screen.queryByRole("button", { name: "Change part 1" })).toBeNull();
    expect(await menuItems("Change part 2")).toEqual(["Move down", "Remove part"]);
  });
});

describe("a change", () => {
  it("is saved, can be undone, and moves focus to the next topic", async () => {
    const { end, sent, router } = openWithTask(response(), { args: remove });
    await heading();
    const details = screen.getByText("Chapter one", { selector: "strong" }).closest("details");
    (details as HTMLDetailsElement).open = true;
    await choose("Change Topic soil", "Remove topic");
    await waitFor(() => expect(status()).toContain("Saving your change…"));
    expect(sent()).toEqual([
      ["/api/jobs", { op: "plan-edit", rig: response().rig.uuid, args: remove }],
    ]);
    expect(router.state.location.search).toBe(`?job=${ids.edit}`);
    expect(button("Change part 1").disabled).toBe(true);
    expect(button("Block docs.example.org").disabled).toBe(true);
    expect(button("Ask for changes").disabled).toBe(true);
    expect(button("Approve and build").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();

    end("succeeded", withoutSoil, { decision: "pending" });
    await waitFor(() => expect(status()).toContain("Plan updated."));
    expect(screen.queryByText("Topic soil")).toBeNull();
    expect(button("Change part 1").disabled).toBe(false);
    await waitFor(() =>
      expect(document.activeElement?.parentElement?.id).toBe("plan-menu-topic-water"),
    );

    fireEvent.click(button("Undo"));
    await waitFor(() => expect(status()).toContain("Undoing your change…"));
    expect(sent().at(-1)?.[0]).toBe(`/api/jobs/${ids.edit}/revert`);
    end("succeeded", response(), {}, ids.undo);
    await waitFor(() => expect(status()).toContain("Your change was undone."));
    expect(screen.getByText("Topic soil")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("can't be undone once the plan changed after it", async () => {
    const { end } = openWithTask(response(), { args: remove });
    await heading();
    fireEvent.click(button("Block docs.example.org"));
    await waitFor(() => expect(status()).toContain("Saving"));
    end("succeeded", undefined, { decision: "pending" });
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(status()).toContain("Undoing"));
    end("failed", undefined, {}, ids.undo);
    await waitFor(() =>
      expect(status()).toContain("This change can't be undone, because the plan changed after it."),
    );
  });

  it("follows its task again after a reload", async () => {
    const { sent } = openWithTask(
      response(),
      {},
      {
        path: `${planUrl}?job=${ids.edit}`,
        jobs: {
          [ids.edit]: {
            ...(await import("../jobs/fixtures.js")).jobFixture({
              id: ids.edit,
              op: "plan-edit",
              decision: "pending",
            }),
          },
        },
      },
    );
    await waitFor(() => expect(status()).toContain("Plan updated."));
    expect(button("Undo").disabled).toBe(false);
    expect(sent()).toEqual([]);
  });

  it.each([
    ["Block docs.example.org", { type: "block-site", site: "docs.example.org" }],
    ["Allow bad.example.org", { type: "allow-site", site: "bad.example.org" }],
    [
      "Add https://ask.example.org/a",
      { type: "add-page", topic: "soil", url: "https://ask.example.org/a" },
    ],
  ])("%s sends one edit", async (name, edit) => {
    const { sent } = openWithTask(
      response({
        plan: {
          avoid: ["bad.example.org"],
          openRequests: [
            {
              topic: "soil",
              title: "Soil",
              depth: "L0",
              reason: "Facts.",
              page: "https://ask.example.org/a",
            },
          ],
        },
      }),
      { args: args(edit) },
    );
    await heading();
    fireEvent.click(button(name));
    fireEvent.click(button(name));
    await waitFor(() => expect(status()).toMatch(/Saving|Opening/));
    expect(sent().map(([, body]) => body.args)).toEqual([args(edit)]);
  });

  it("removes a source by its address", async () => {
    const { sent } = openWithTask(response(), {});
    await heading();
    fireEvent.click(screen.getByRole("button", { name: "Remove Page soil-a", hidden: true }));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1].args).toEqual(
      args({ type: "remove-page", topic: "soil", url: "https://docs.example.org/soil-a" }),
    );
  });

  it("is possible while a build waits, and not while it runs", async () => {
    const { state } = openPlan(response({ plan: approved, build: { ...build, state: "waiting" } }));
    await heading();
    expect(button("Block docs.example.org").disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Continue building" })).toBeNull();
    state.plan = response({ plan: approved, build });
    await waitFor(() => expect(button("Block docs.example.org").disabled).toBe(true), {
      timeout: 8000,
    });
  }, 12_000);
});

describe("adding a page", () => {
  const url = "https://www.example.org/a";
  const openDialog = async () => {
    await choose("Change Topic soil", "Add a page");
    await screen.findByRole("dialog", { name: "Add a page for Topic soil" });
    return screen.getByLabelText<HTMLInputElement>("Page address");
  };

  it.each(["", "example", "http://example.org/a", "https://me:pw@example.org/", "C:\\notes.md"])(
    "refuses %j before it sends anything",
    async (value) => {
      const { sent } = openPlan(response());
      const input = await openDialog();
      fireEvent.change(input, { target: { value } });
      fireEvent.click(button("Add page"));
      expect((await screen.findByRole("alert")).textContent).toBe(
        "Enter a full address that starts with https.",
      );
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(sent()).toEqual([]);
    },
  );

  it("opens the page, and says when it can't be read", async () => {
    const edit = args({ type: "add-page", topic: "soil", url });
    const { end, sent, state } = openWithTask(response(), { args: edit });
    fakeSocket(
      (id) => [
        {
          v: 1,
          jobId: id,
          seq: 1,
          at: "2026-12-23T10:15:00.000Z",
          type: "gate_result",
          taskId: "plan-edit",
          attempt: 1,
          ok: false,
          errors: 1,
          warnings: 0,
          diagnostics: [
            {
              code: "plan.page.unreadable",
              severity: "error",
              file: "rig.yaml",
              field: "x",
              message: "x",
            },
          ],
        },
      ],
      () => state.jobs[ids.edit] as never,
    );
    fireEvent.change(await openDialog(), { target: { value: ` ${url} ` } });
    fireEvent.click(button("Add page"));
    await waitFor(() => expect(status()).toContain("Opening the page…"));
    expect(sent()[0]?.[1].args).toEqual(edit);
    expect(screen.queryByRole("dialog")).toBeNull();
    end("failed");
    await waitFor(() =>
      expect(status()).toContain("That page could not be read, so it wasn't added."),
    );
    expect(screen.queryByRole("link", { name: "Open task" })).toBeNull();
  });
});

describe("a change that isn't saved", () => {
  const refuse = (code: string, issues?: object[]) => () =>
    Response.json(
      { error: { code, message: "private", ...(issues && { issues }) } },
      { status: 409 },
    );
  it.each([
    ["plan.site.cited", "That site stays, because written lessons use it."],
    ["plan.topic.unknown", "The plan changed in the meantime. Check it and try again."],
    ["plan.part.started", "That part has already started, so it stays in the plan."],
    ["plan.new", "Your change wasn't saved. The plan is as it was."],
  ])("explains %s, and stays usable", async (code, text) => {
    openPlan(response(), {
      start: refuse("plan_edit_refused", [{ path: "args.edits.0", message: "private", code }]),
    });
    await heading();
    fireEvent.click(button("Block docs.example.org"));
    await waitFor(() => expect(status()).toContain(text));
    expect(button("Block docs.example.org").disabled).toBe(false);
    expect(document.body.textContent).not.toContain("private");
  });

  it.each([
    ["rig_busy", "This course already has a task running. Try again when it finishes."],
    ["too_many_jobs", "Too many tasks are running. Try again when one finishes."],
  ])("uses the app's sentence for %s", async (code, text) => {
    openPlan(response(), { start: refuse(code) });
    await heading();
    fireEvent.click(button("Block docs.example.org"));
    await waitFor(() => expect(status()).toContain(text));
  });

  it("links to the task when nothing else is known", async () => {
    const { end, state } = openWithTask(response(), {});
    fakeSocket(
      () => [],
      () => state.jobs[ids.edit] as never,
    );
    await heading();
    fireEvent.click(button("Block docs.example.org"));
    await waitFor(() => expect(status()).toContain("Saving"));
    end("failed");
    await waitFor(() =>
      expect(status()).toContain("Your change wasn't saved. The plan is as it was."),
    );
    expect(screen.getByRole("link", { name: "Open task" }).getAttribute("href")).toBe(
      `/activity/${ids.edit}`,
    );
  });
});

describe("a course outside Git", () => {
  it("starts nothing without the learner's agreement", async () => {
    const { sent } = openWithTask(response({ needsGitConsent: true }), {});
    await heading();
    const box = screen.getByRole("checkbox", { name: "Keep this course's history in Git" });
    expect(box.getAttribute("aria-checked")).toBe("false");
    for (const name of ["Block docs.example.org", "Ask for changes", "Approve and build"]) {
      expect(button(name).disabled).toBe(true);
      fireEvent.click(button(name));
    }
    expect(sent()).toEqual([]);
    fireEvent.click(box);
    fireEvent.click(button("Block docs.example.org"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1].flags).toEqual({ gitInit: true });
  });

  it("isn't asked about inside Git, and sends no flag", async () => {
    const { sent } = openWithTask(response(), {});
    await heading();
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(button("Block docs.example.org"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1]).not.toHaveProperty("flags");
  });
});

it("asks for a waiting site's own answer", async () => {
  const { sent } = openWithTask(
    response({
      plan: { ...approved, siteAccess: [site("new.example.org", { state: "waiting" })] },
    }),
    {},
  );
  await heading();
  fireEvent.click(button("Allow new.example.org"));
  await waitFor(() =>
    expect(sent()[0]?.[1].args).toEqual(args({ type: "allow-site", site: "new.example.org" })),
  );
  vi.unstubAllGlobals();
});
