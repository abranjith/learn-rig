import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import {
  approved,
  chapter,
  heading,
  openPlan,
  part,
  plan,
  planUrl,
  response,
  site,
  topic,
  web,
} from "./fixture.js";

const label = () => screen.getByTestId("plan-state").textContent;
const section = (name: string) => screen.getByRole("region", { name });
const details = (title: string) =>
  screen.getByText(title, { selector: "strong" }).closest("details") as HTMLDetailsElement;

describe("loading", () => {
  it("names what it is waiting for", async () => {
    fakeApi(({ pathname }) =>
      pathname.endsWith("/plan")
        ? new Promise<Response>(() => {})
        : Response.json(pathname === "/api/settings" ? settings : detail),
    );
    renderShell(planUrl);
    expect(await screen.findByLabelText("Loading the plan")).toBeTruthy();
  });

  it("offers to try again", async () => {
    const { state } = openPlan(response());
    state.planStatus = 404;
    expect(await screen.findByText("The plan could not be loaded.")).toBeTruthy();
    state.planStatus = 200;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("plan-state")).toBeTruthy();
  });

  it("says when there is no such course", async () => {
    fakeApi(({ pathname }) =>
      pathname === "/api/settings"
        ? Response.json(settings)
        : Response.json({ error: { code: "not_found", message: "x" } }, { status: 404 }),
    );
    renderShell(planUrl);
    expect(await screen.findByText("Course not found")).toBeTruthy();
  });

  it("explains a course that can't be opened", async () => {
    const { coverage: _c, phases: _p, manifest: _m, curriculum: _u, ...rest } = detail;
    openPlan(response(), { course: { ...rest, availability: "missing" } });
    expect(await screen.findByText("The course folder could not be found.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open course tools" }).getAttribute("href")).toBe(
      `/courses/${rig.uuid}/tools`,
    );
  });

  it("ignores a task that isn't there any more", async () => {
    openPlan(response(), { path: `${planUrl}?job=01ARZ3NDEKTSV4RRFFQ69G5FC9` });
    await heading();
    await waitFor(() =>
      expect(
        screen.getByRole<HTMLButtonElement>("button", { name: "Ask for changes" }).disabled,
      ).toBe(false),
    );
  });
});

describe("the header", () => {
  it.each([
    ["Draft", response(), "Check what this course will cover."],
    ["Approved", response({ plan: approved }), "You approved this plan."],
    [
      "Complete",
      response({ plan: { ...approved, parts: [part("a", { state: "done", started: true })] } }),
      "Every stage of this plan is written.",
    ],
  ])("of a plan that is %s", async (state, given, hint) => {
    openPlan(given);
    expect((await heading()).textContent).toBe("Plan for Sample topics");
    expect(label()).toBe(state);
    expect(screen.getByText(new RegExp(`^${hint}`))).toBeTruthy();
    expect(screen.getByText("2 chapters · 6 topics · 2 stages · 7 lessons")).toBeTruthy();
    expect(screen.queryAllByRole("link", { name: "Go to approval" })).toHaveLength(
      state === "Draft" ? 1 : 0,
    );
  });

  it("is linked from the course page", async () => {
    fakeApi(({ pathname }) => Response.json(pathname === "/api/settings" ? settings : detail));
    renderShell(`/courses/${rig.uuid}`);
    expect((await screen.findByRole("link", { name: "View plan" })).getAttribute("href")).toBe(
      planUrl,
    );
  });
});

describe("chapters", () => {
  it("are closed at first and hold their topics", async () => {
    openPlan(response());
    await heading();
    const one = details("Chapter one");
    expect(one.open).toBe(false);
    expect(within(one).getByText("4 topics · Start, Explore")).toBeTruthy();
    fireEvent.click(one.querySelector("summary") as HTMLElement);
    await waitFor(() => expect(one.open).toBe(true));
    expect(within(one).getByText("What plants stand in.")).toBeTruthy();
    expect(within(one).getByText("Depths: Start, Explore")).toBeTruthy();
    const challenge = within(one).getByRole("heading", { name: "Challenge: Topic trial" });
    expect(challenge.closest("li")?.textContent).toContain("No lesson of its own");
  });

  it("say when there are no topics", async () => {
    openPlan(response({ plan: { chapters: [], size: { ...plan.size, topics: 0 } } }));
    expect(
      await screen.findByText("This plan has no topics yet. Ask for changes to add some."),
    ).toBeTruthy();
  });
});

describe("sources", () => {
  const show = async (...sources: ReturnType<typeof web>[]) => {
    openPlan(response({ plan: { chapters: [chapter("one", [topic("soil", { sources })])] } }));
    await heading();
    details("Chapter one").open = true;
    return within(await screen.findByRole("list", { name: "Sources for Topic soil" }));
  };

  it("show the page's own date, or when it was opened", async () => {
    const list = await show(web("a", { published: "2024-05-01" }), web("b"));
    expect(list.getByText("Web page · docs.example.org · Updated May 2024")).toBeTruthy();
    expect(list.getByText(/^Web page · docs\.example\.org · Opened Dec 2\d, 2026$/)).toBeTruthy();
    expect(list.getAllByText("Why: It explains the basics.")).toHaveLength(2);
    const link = list.getByRole("link", { name: "Page a" });
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.getAttribute("target")).toBe("_blank");
  });

  it.each(["http://docs.example.org/a", "javascript:alert(1)"])("never link to %s", async (url) => {
    const list = await show(web("a", { via: { type: "web", tool: "web", url } }));
    expect(list.getByText("Page a")).toBeTruthy();
    expect(list.queryByRole("link")).toBeNull();
  });

  it("are plain text, whatever a page says", async () => {
    const list = await show(web("a", { title: "<b>Bold</b> *star*", why: "[x](https://a.b)" }));
    expect(list.getByText("<b>Bold</b> *star*")).toBeTruthy();
    expect(list.getByText("Why: [x](https://a.b)")).toBeTruthy();
    expect(document.querySelector("li b")).toBeNull();
  });

  it("say which ones don't count, and name the learner's own files", async () => {
    const list = await show(
      web("a", { chars: 100 }),
      web("b", { bridge: "azure" }),
      web("c", { via: { type: "local", source: "notes", path: "a.md" }, chars: 100 }),
    );
    expect(list.getAllByText(/little text/)).toHaveLength(1);
    expect(list.getAllByText(/for a comparison/)).toHaveLength(1);
    expect(list.getByText(/^Your files · Opened/)).toBeTruthy();
  });
});

describe("what needs attention", () => {
  const short = (id: string, reason: "no-source" | "one-source") => ({
    topic: id,
    title: `Topic ${id}`,
    reason,
    thin: 0,
  });

  it("comes in order, with the first five of each kind", async () => {
    const attention = [
      ...Array.from({ length: 7 }, (_, n) => ({ ...short("soil", "no-source"), title: `T${n}` })),
      short("water", "one-source"),
    ].map((item, index) => ({ ...item, topic: index < 7 ? `t${index}` : item.topic }));
    openPlan(response({ plan: { attention, questions: ["Which climate?"] } }));
    await heading();
    const text = section("Needs your attention").textContent ?? "";
    const order = ["T0 has no", "T4 has no", "Show 2 more", "T6 has no", "The agent asks: Which"];
    const places = [...order, "Topic water has only one source."].map((item) => text.indexOf(item));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places).not.toContain(-1);
  });

  it("leads to the topic and opens its chapter", async () => {
    openPlan(response({ plan: { attention: [short("soil", "no-source")] } }));
    fireEvent.click(await screen.findByRole("link", { name: "Topic soil has no source yet." }));
    expect(details("Chapter one").open).toBe(true);
    expect(document.activeElement?.id).toBe("plan-topic-soil");
  });

  it("isn't there without a reason, and nor is what was left out", async () => {
    openPlan(response());
    await heading();
    expect(screen.queryByText("Needs your attention")).toBeNull();
    expect(screen.queryByText("Left out")).toBeNull();
  });

  it("shows what was left out, closed", async () => {
    openPlan(response({ plan: { leftOut: [{ title: "Bees", why: "Another course." }] } }));
    await heading();
    expect(details("Left out").open).toBe(false);
    expect(details("Left out").textContent).toContain("BeesAnother course.");
  });
});

describe("sites", () => {
  const hosts = (n: number) =>
    Array.from({ length: n }, (_, i) => site(`s${i}.example.org`, { topics: 1 }));

  it("folds away a long list, with a filter, and keeps a waiting site in sight", async () => {
    openPlan(
      response({
        plan: { siteAccess: [...hosts(6), site("new.example.org", { state: "waiting" })] },
      }),
    );
    const fold = (await screen.findByText("6 sites", { selector: "summary *" })).closest(
      "details",
    ) as HTMLDetailsElement;
    expect(fold.open).toBe(false);
    expect(within(fold).queryByText("new.example.org")).toBeNull();
    expect(screen.getByText("new.example.org")).toBeTruthy();
    fireEvent.click(fold.querySelector("summary") as HTMLElement);
    const filter = within(fold).getByLabelText("Find a site");
    fireEvent.change(filter, { target: { value: "S3." } });
    expect(within(fold).getByText("s3.example.org")).toBeTruthy();
    expect(within(fold).queryByText("s2.example.org")).toBeNull();
    fireEvent.change(filter, { target: { value: "zzz" } });
    expect(within(fold).getByRole("status").textContent).toBe("No sites match.");
  });

  it("shows a short list openly", async () => {
    openPlan(response({ plan: { siteAccess: hosts(5) } }));
    expect((await screen.findByText("s4.example.org")).closest("details")).toBeNull();
    expect(screen.queryByLabelText("Find a site")).toBeNull();
  });

  it("come by use, with their state, and then the blocked ones", async () => {
    openPlan(
      response({
        plan: {
          ...approved,
          siteAccess: [
            site("small.example.org", { state: "approved", topics: 1 }),
            site("big.example.org", { state: "waiting", topics: 3 }),
          ],
          avoid: ["bad.example.org"],
        },
      }),
    );
    await heading();
    const rows = within(section("Sites this course may read"))
      .getAllByRole("listitem")
      .map(({ textContent }) => textContent);
    expect(rows).toEqual([
      "big.example.orgUsed by 3 topics · Waiting for your approvalAllowBlock",
      "small.example.orgUsed by 1 topicBlock",
      "bad.example.orgAllow",
    ]);
  });

  it("say why one can't be blocked, with at most three lessons", async () => {
    const citedBy = ["A", "B", "C", "D", "E"].map((title) => ({
      topic: "soil",
      title,
      level: "L0",
    }));
    openPlan(response({ plan: { siteAccess: [site("docs.example.org", { citedBy })] } }));
    expect(
      await screen.findByText(
        "Lessons already use this site: A (Start), B (Start), C (Start) and 2 more. Rewrite them before you block it.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Block/ })).toBeNull();
  });

  it.each([
    ["live", "Lessons can read any page on these sites and nothing else."],
    ["provided", /^This course also uses your own files or tools/],
  ] as const)("say what lessons read when access is %s", async (webAccess, hint) => {
    openPlan(response({ plan: { webAccess } }));
    expect(await screen.findByText(hint)).toBeTruthy();
  });

  it("say when there are none", async () => {
    openPlan(response({ plan: { siteAccess: [] } }));
    expect(await screen.findByText("This plan uses no websites.")).toBeTruthy();
  });
});

describe("the build order", () => {
  const parts = [
    part("a", { title: "Basics", state: "partial", started: true, done: 1 }),
    part("b", { title: "More", lessons: 1 }),
    part("c", { title: "Cards", unit: "card", state: "waiting", lessons: 0 }),
    part("d", { title: "Tasks", unit: "challenge", lessons: 2 }),
  ];
  const rows = () =>
    within(section("Build order"))
      .getAllByRole("listitem")
      .map(({ textContent }) => textContent);

  it("counts lessons, and no flashcards before their lessons are written", async () => {
    openPlan(response({ plan: { ...approved, parts } }));
    await heading();
    expect(rows()).toEqual([
      "Stage 1 · Basics1 of 4 lessons written · In progress",
      "Stage 2 · More1 lesson · Ready",
      "Stage 3 · CardsWaiting",
      "Stage 4 · Tasks0 of 2 challenges · Ready",
    ]);
  });

  it("has no states before approval", async () => {
    openPlan(response({ plan: { parts: parts.slice(1, 3) } }));
    await heading();
    expect(rows()).toEqual(["Stage 1 · More1 lesson", "Stage 2 · Cards"]);
  });

  it("puts the sections in reading order", async () => {
    openPlan(
      response({
        plan: { questions: ["Which climate?"], leftOut: [{ title: "Bees", why: "Later." }] },
      }),
    );
    await heading();
    const text = document.querySelector("main")?.textContent ?? "";
    const places = [
      "Plan for",
      "Needs your attention",
      "Chapters",
      "Left out",
      "Sites this course may read",
      "Build order",
      "Next step",
    ].map((title) => text.indexOf(title));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places).not.toContain(-1);
  });
});
