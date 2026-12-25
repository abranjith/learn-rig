import type { CourseUpdate, OpenWebName, PlanResponse } from "@learn-rig/contract";
import { openWebNamesDigest, sharedNames } from "@learn-rig/contract";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { detail } from "../../support/fake-api.js";
import {
  approved,
  build,
  button,
  change,
  heading,
  openPlan,
  openWithTask,
  response,
  status,
  update,
} from "./fixture.js";

const changed = (over: Partial<CourseUpdate> = {}, rest: Partial<PlanResponse> = {}) =>
  response({
    plan: { ...approved, pendingChangeSet: true },
    ...rest,
    update: { ...update, ...over },
  });
const region = () => screen.getByRole("region", { name: "Changes to your course" });
const primaries = () =>
  [...document.querySelectorAll('[data-variant="primary"]')].map((item) => item.textContent);
const noSource = { kind: "no-source", node: "kits", title: "Topic kits" } as const;
const names: OpenWebName[] = [
  { kind: "course", id: "sample-topics", name: "Sample topics" },
  { kind: "depth", id: "l0", name: "Start" },
  { kind: "chapter", id: "one", name: "Chapter one" },
  { kind: "topic", id: "soil", name: "Topic soil", chapter: "one" },
  { kind: "topic", id: "water", name: "Topic water", chapter: "one" },
];
const isPrivate = { openWeb: { private: true, names } };
const type = async (value: string) =>
  fireEvent.change(await screen.findByLabelText("What should change?"), { target: { value } });

describe("changes to a course", () => {
  it("aren't mentioned when there are none", async () => {
    openPlan(response({ plan: approved }));
    await heading();
    expect(screen.queryByText("Changes to your course")).toBeNull();
    expect(screen.queryByText("Your current course")).toBeNull();
    expect(screen.queryByRole("button", { name: "Discard changes" })).toBeNull();
    expect(primaries()).toEqual(["Build this course"]);
  });

  it("show what is added, in order, above the current course", async () => {
    openPlan(changed());
    await heading();
    const view = within(region());
    expect(view.getByText('You asked: "Add a chapter on testing."')).toBeTruthy();
    expect(view.getByText("Adds 4 topics, 4 lessons and 1 challenge in 1 stage")).toBeTruthy();
    const order = [
      "Chapter testing",
      "Left out",
      "New sites",
      "New stages",
      "Next step",
      "Your current course",
    ];
    const text = document.querySelector("main")?.textContent ?? "";
    const at = order.map((item) => text.indexOf(item));
    expect(at.every((position) => position >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    const current = screen.getByText("Your current course").closest("details");
    expect(current?.open).toBe(false);
    expect(primaries()).toEqual(["Approve and build"]);
  });

  it("describe every kind of change with depth labels, never ids", async () => {
    openPlan(changed());
    await heading();
    const text = region().textContent ?? "";
    for (const part of [
      'Was "Topic water"',
      "From Chapter two",
      "Now builds on Topic soil, Topic light",
      "Adds Explore",
      "Topics in a new order",
      "Topic trial",
      "Removed",
      "Your progress on them is kept.",
      "What a kit measures.",
      "It explains the basics.",
    ])
      expect(text).toContain(part);
    expect(text).not.toMatch(/\bL\d\b|\bp1\b/);
  });

  it("offer Remove for new topics that a chapter can spare", async () => {
    const { end, sent } = openWithTask(changed(), {});
    await heading();
    const removes = within(region())
      .getAllByRole("button", { name: /from these changes$/, hidden: true })
      .map((item) => item.getAttribute("aria-label"));
    expect(removes).toEqual([
      "Remove Topic kits from these changes",
      "Remove Topic labs from these changes",
      "Remove Chapter testing from these changes",
    ]);
    fireEvent.click(
      screen.getByRole("button", { name: "Remove Topic kits from these changes", hidden: true }),
    );
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1]).toMatchObject({
      op: "plan-edit",
      args: { edits: [{ type: "remove-new", id: "kits" }] },
    });
    end("succeeded", changed({ attention: [] }));
    await waitFor(() => expect(status()).toContain("Plan updated."));
  });

  it("say so when only the outline changes", async () => {
    openPlan(
      changed({
        size: { chapters: 0, topics: 0, lessons: 0, challenges: 0 },
        parts: [],
        sites: [],
      }),
    );
    await heading();
    expect(screen.getByText("Changes the outline only. No new lessons.")).toBeTruthy();
    expect(screen.queryByText("New stages")).toBeNull();
    expect(screen.queryByText("New sites")).toBeNull();
  });

  it("explain when lessons lose the open web", async () => {
    openPlan(changed({ openWebChange: true }));
    await heading();
    expect(screen.getByText(/no other web pages/)).toBeTruthy();
  });
});

describe("approving changes", () => {
  it("builds with one button", async () => {
    const { sent } = openWithTask(changed(), {});
    await heading();
    fireEvent.click(button("Approve and build"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(JSON.stringify(sent()[0])).toContain('"approve":true');
  });

  it("can stop after approving", async () => {
    const { end, sent } = openWithTask(changed(), { op: "approve" });
    await heading();
    fireEvent.click(button("Approve only"));
    await waitFor(() => expect(status()).toContain("Approving"));
    expect(sent()[0]?.[1]).toMatchObject({ op: "approve", args: {} });
    end("succeeded", response({ plan: approved }));
    await waitFor(() => expect(status()).toContain("Changes approved."));
    expect(screen.queryByText("Changes to your course")).toBeNull();
  });

  it("needs a source for every new topic, and says so", async () => {
    openPlan(
      changed({
        attention: [noSource, { kind: "one-source", node: "labs", title: "Topic labs" }],
      }),
    );
    await heading();
    expect(button("Approve and build").disabled).toBe(true);
    expect(button("Approve only").disabled).toBe(true);
    expect(screen.getByText("Every new topic needs at least one source first.")).toBeTruthy();
    const attention = within(screen.getByRole("region", { name: "Needs your attention" }));
    expect(attention.getByText(/^No source found for Topic kits/)).toBeTruthy();
    expect(attention.getByText("Only one source for Topic labs.")).toBeTruthy();
    expect(button("Discard changes").disabled).toBe(false);
  });

  it("isn't blocked by a topic with one source", async () => {
    openPlan(changed({ attention: [{ ...noSource, kind: "one-source" }] }));
    await heading();
    expect(button("Approve and build").disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Find sources again" })).toBeNull();
  });

  it("names chapters without any sources once, and searches again for the changes", async () => {
    const [testing, one] = update.chapters;
    if (!testing || !one) throw new Error("fixture");
    const bare = testing.topics.map((topic) => ({ ...topic, planned: [] }));
    const attention = ["why", "kits", "labs"].map((id) => ({
      ...noSource,
      node: id,
      title: `Topic ${id}`,
    }));
    const { sent } = openWithTask(
      changed({ chapters: [{ ...testing, topics: bare }, one], attention }),
      { op: "research" },
    );
    await heading();
    expect(screen.getByText("No sources yet for Chapter testing.")).toBeTruthy();
    expect(screen.queryByText(/^No source found for/)).toBeNull();
    fireEvent.click(button("Find sources again"));
    await waitFor(() => expect(status()).toContain("Finding sources"));
    expect(sent()[0]?.[1]).toMatchObject({ op: "research", args: { pending: true } });
  });

  it("can only be asked again or discarded when they no longer fit", async () => {
    const problem = {
      code: "x",
      severity: "error",
      message: "private",
      file: "a",
      field: "b",
    } as const;
    openPlan(changed({ problems: [problem] }));
    await heading();
    expect(screen.getByText(/^These changes no longer fit your course/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    expect(button("Ask for changes").disabled).toBe(false);
    expect(button("Discard changes").disabled).toBe(false);
    expect(document.body.textContent).not.toContain("private");
  });

  it.each(["running", "waiting"] as const)("waits while a build is %s", async (state) => {
    openPlan(changed({}, { build: { ...build, state } }));
    await heading();
    expect(button("Approve and build").disabled).toBe(true);
    expect(button("Approve only").disabled).toBe(true);
    expect(button("Discard changes").disabled).toBe(state === "running");
    expect(screen.getByText("This course is already being built.")).toBeTruthy();
  });
});

describe("discarding changes", () => {
  it("asks first", async () => {
    const { end, sent } = openWithTask(changed(), {
      args: { edits: [{ type: "discard-update" }] },
    });
    await heading();
    fireEvent.click(button("Discard changes"));
    const dialog = within(await screen.findByRole("dialog", { name: "Discard these changes?" }));
    fireEvent.click(dialog.getByRole("button", { name: "Keep reviewing" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent()).toHaveLength(0);
    fireEvent.click(button("Discard changes"));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Discard changes" }),
    );
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1]).toMatchObject({
      op: "plan-edit",
      args: { edits: [{ type: "discard-update" }] },
    });
    end("succeeded", response({ plan: approved }));
    await waitFor(() => expect(status()).toContain("Changes discarded."));
    expect(screen.queryByText("Changes to your course")).toBeNull();
  });
});

describe("asking for changes to an approved course", () => {
  const ask = async (value = "Add bees.") => {
    await heading();
    fireEvent.click(button("Ask for changes"));
    await type(value);
  };

  it("keeps the course in view while they are prepared, then leads to them", async () => {
    const { end, sent } = openWithTask(response({ plan: approved }), { op: "revise" });
    await ask();
    expect(screen.queryByRole("group", { name: "Names to share for this search" })).toBeNull();
    fireEvent.click(button("Plan these changes"));
    await waitFor(() => expect(status()).toContain("You can keep learning meanwhile."));
    expect(sent()[0]?.[1].args).toEqual({ note: "Add bees." });
    expect(screen.getByText("Chapter one")).toBeTruthy();
    end("succeeded", changed());
    expect((await screen.findAllByText("Your changes are ready to review.")).length).toBe(1);
    expect(document.activeElement?.textContent).toBe("Changes to your course");
  });

  it("shows what was saved when some chapters failed", async () => {
    const { end } = openWithTask(response({ plan: approved }), { op: "revise" });
    await ask();
    fireEvent.click(button("Plan these changes"));
    await waitFor(() => expect(status()).toContain("keep learning"));
    end("failed", changed({ attention: [noSource] }), { decision: "pending" });
    expect(await screen.findByText(/^No source found for Topic kits/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open task" })).toBeTruthy();
  });

  it("can stay off the web", async () => {
    const { sent } = openWithTask(response({ plan: approved, ...isPrivate }), { op: "revise" });
    await ask();
    expect(screen.getByRole("group", { name: "Names to share for this search" })).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Search the web for good sources" }));
    expect(screen.queryByRole("group", { name: "Names to share for this search" })).toBeNull();
    expect(screen.getByText("Uses only the sources this course already has.")).toBeTruthy();
    fireEvent.click(button("Plan these changes"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1].args).toEqual({ note: "Add bees.", noResearch: true });
  });

  it("shows every name, ticked, and sends only what stays ticked", async () => {
    const { sent } = openWithTask(response({ plan: approved, ...isPrivate }), { op: "revise" });
    await ask();
    const group = within(screen.getByRole("group", { name: "Names to share for this search" }));
    const boxes = group.getAllByRole("checkbox");
    expect(boxes).toHaveLength(names.length);
    expect(boxes.every((box) => box.getAttribute("aria-checked") === "true")).toBe(true);
    fireEvent.click(group.getByRole("checkbox", { name: /Topic soil/ }));
    expect(group.getByText(/get sources only from your own material/)).toBeTruthy();
    fireEvent.click(button("Plan these changes"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1].args).toEqual({
      note: "Add bees.",
      keepPrivate: ["soil"],
      shareNames: await openWebNamesDigest(sharedNames(names, ["soil"])),
    });
  });

  it("keeps a chapter's topics private with it", async () => {
    openPlan(response({ plan: approved, ...isPrivate }));
    await ask();
    fireEvent.click(screen.getByRole("checkbox", { name: /Chapter one/ }));
    for (const name of [/Topic soil/, /Topic water/]) {
      const box = screen.getByRole<HTMLButtonElement>("checkbox", { name });
      expect([box.getAttribute("aria-checked"), box.disabled]).toEqual(["false", true]);
    }
  });

  it("lists the names again when they changed, and keeps the note", async () => {
    const { state } = openPlan(response({ plan: approved, ...isPrivate }), {
      start: () =>
        Response.json({ error: { code: "names_changed", message: "private" } }, { status: 409 }),
    });
    await ask();
    const bees: OpenWebName = { kind: "topic", id: "bees", name: "Topic bees", chapter: "one" };
    state.plan = response({
      plan: approved,
      openWeb: { private: true, names: [...names, bees] },
    });
    fireEvent.click(button("Plan these changes"));
    expect(await screen.findByRole("checkbox", { name: /Topic bees/ })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).not.toContain("private");
    expect(screen.getByLabelText<HTMLTextAreaElement>("What should change?").value).toBe(
      "Add bees.",
    );
  });
});

describe("finding sources with private names", () => {
  it("asks which names to share first", async () => {
    const requests: [string, unknown][] = [];
    openPlan(changed({ attention: [noSource] }, isPrivate), {
      start: (path, body) => {
        requests.push([path, body]);
        return path.endsWith("/open-web-names")
          ? Response.json(isPrivate.openWeb)
          : new Response(null, { status: 500 });
      },
    });
    await heading();
    fireEvent.click(button("Find sources again"));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.click(await dialog.findByRole("checkbox", { name: /Topic soil/ }));
    fireEvent.click(dialog.getByRole("button", { name: "Find sources" }));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[0]?.[1]).toEqual({ op: "research", args: { pending: true } });
    expect(requests[1]?.[1]).toMatchObject({
      op: "research",
      args: {
        pending: true,
        keepPrivate: ["soil"],
        shareNames: await openWebNamesDigest(sharedNames(names, ["soil"])),
      },
    });
  });
});

describe("a topic with new lessons", () => {
  it("can get a page, up to the limit", async () => {
    const [testing] = update.chapters;
    if (!testing) throw new Error("fixture");
    openPlan(
      changed({
        chapters: [
          {
            ...testing,
            topics: [
              change("why", { role: "overview" }),
              change("check", { levels: [], planned: [] }),
            ],
          },
        ],
      }),
      { course: detail },
    );
    await heading();
    const names = within(region())
      .getAllByRole("button", { name: /^Add a page/, hidden: true })
      .map((item) => item.getAttribute("aria-label"));
    expect(names).toHaveLength(1);
    expect(names[0]).toContain("Topic why");
  });
});
