import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { answersNote } from "../../../src/features/plan/answers.js";
import {
  approved,
  build,
  button,
  heading,
  openPlan,
  openWithTask,
  response,
  site,
  status,
} from "./fixture.js";

const note = () => screen.findByLabelText<HTMLTextAreaElement>("What should change?");
const type = async (value: string) => fireEvent.change(await note(), { target: { value } });
const busy = () =>
  Response.json({ error: { code: "rig_busy", message: "private" } }, { status: 409 });

describe("asking for changes", () => {
  it("keeps a draft based on private sources off the web", async () => {
    const { sent } = openWithTask(response({ openWeb: { private: true, names: [] } }), {
      op: "revise",
    });
    await heading();
    fireEvent.click(button("Ask for changes"));
    await type("Add bees.");
    expect(screen.getByText(/without searching the web/)).toBeTruthy();
    fireEvent.click(button("Send request"));
    await waitFor(() =>
      expect(sent()[0]?.[1].args).toEqual({ note: "Add bees.", noResearch: true }),
    );
  });

  it("sends the note, follows the task and says when to check a draft", async () => {
    const { end, sent } = openWithTask(response(), { op: "revise" });
    await heading();
    fireEvent.click(button("Ask for changes"));
    await type("  Add a topic about bees. ");
    fireEvent.click(button("Send request"));
    await waitFor(() => expect(status()).toContain("The agent is updating the plan."));
    expect(sent()[0]?.[1]).toEqual({
      op: "revise",
      rig: response().rig.uuid,
      args: { note: "Add a topic about bees." },
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    end("succeeded", undefined, { decision: "pending" });
    await waitFor(() =>
      expect(status()).toContain("The plan was updated. Check it before you approve."),
    );
    expect(button("Undo")).toBeTruthy();
    fireEvent.click(button("Ask for changes"));
    expect((await note()).value).toBe("");
  });

  it("says when a request failed, and leads to the task", async () => {
    const { end } = openWithTask(response(), { op: "revise" });
    await heading();
    fireEvent.click(button("Ask for changes"));
    await type("More.");
    fireEvent.click(button("Send request"));
    await waitFor(() => expect(status()).toContain("The agent is updating"));
    end("failed");
    await waitFor(() => expect(status()).toContain("The plan could not be updated."));
    expect(screen.getByRole("link", { name: "Open task" })).toBeTruthy();
  });

  it("keeps the note when the course is busy, and when the dialog closes", async () => {
    openPlan(response(), { start: busy });
    await heading();
    fireEvent.click(button("Ask for changes"));
    await type("Less theory.");
    fireEvent.click(button("Send request"));
    expect((await screen.findByRole("alert")).textContent).toContain("already has a task running");
    expect((await note()).value).toBe("Less theory.");
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(button("Ask for changes"));
    expect((await note()).value).toBe("Less theory.");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("needs a note of at most 2,000 characters", async () => {
    openPlan(response());
    await heading();
    fireEvent.click(button("Ask for changes"));
    const send = () => button("Send request").disabled;
    expect((await note()).maxLength).toBe(2000);
    for (const [value, disabled] of [
      ["", true],
      ["   ", true],
      ["a".repeat(2001), true],
      ["a".repeat(2000), false],
    ] as const) {
      await type(value);
      expect(send()).toBe(disabled);
    }
  });
});

describe("answering questions", () => {
  const first = "Which climate do you garden in?";
  const second = "Do you want to grow food?";
  const asking = (extra = {}) => response({ plan: { questions: [first, second], ...extra } });
  const box = (question: string) => screen.getByLabelText<HTMLTextAreaElement>(question);
  const answer = (question: string, value: string) =>
    fireEvent.change(box(question), { target: { value } });
  const update = () => button("Update the plan");

  it("sends every answer in one request, and none that is empty", async () => {
    const { end, sent } = openWithTask(asking(), { op: "revise" });
    await heading();
    expect(update().disabled).toBe(true);
    answer(first, "   ");
    expect(update().disabled).toBe(true);
    answer(first, " A mild one. ");
    answer(second, "Yes, herbs.");
    expect(sent()).toEqual([]);
    fireEvent.click(update());
    fireEvent.click(update());
    await waitFor(() => expect(status()).toContain("The agent is updating the plan."));
    expect(sent().map(([, body]) => body.args)).toEqual([
      { note: `Answer to "${first}": A mild one.\n\nAnswer to "${second}": Yes, herbs.` },
    ]);
    // The page stays in use while the agent works.
    expect(box(second).disabled).toBe(false);
    end("succeeded", asking({ questions: [second] }), { decision: "pending" });
    await waitFor(() => expect(status()).toContain("The plan was updated."));
    expect(screen.queryByLabelText(first)).toBeNull();
    await waitFor(() => expect(box(second).value).toBe(""));
  });

  it("leaves out a question without an answer", async () => {
    const { sent } = openWithTask(asking(), { op: "revise" });
    await heading();
    answer(second, "No.");
    fireEvent.click(update());
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1].args).toEqual({ note: `Answer to "${second}": No.` });
  });

  it("keeps the answers when the task fails, and sends them again", async () => {
    const { end, sent } = openWithTask(asking(), { op: "revise" });
    await heading();
    answer(first, "Mild.");
    fireEvent.click(update());
    await waitFor(() => expect(status()).toContain("The agent is updating"));
    expect(update().disabled).toBe(true);
    end("failed");
    await waitFor(() => expect(update().disabled).toBe(false));
    expect(box(first).value).toBe("Mild.");
    fireEvent.click(update());
    await waitFor(() => expect(sent()).toHaveLength(2));
  });

  it("keeps an answer that was typed while the agent worked", async () => {
    const { end } = openWithTask(asking(), { op: "revise" });
    await heading();
    answer(first, "Mild.");
    fireEvent.click(update());
    await waitFor(() => expect(status()).toContain("The agent is updating"));
    answer(second, "Yes.");
    end("succeeded", asking());
    await waitFor(() => expect(box(first).value).toBe(""));
    expect(box(second).value).toBe("Yes.");
    await waitFor(() => expect(update().disabled).toBe(false));
  });

  it("keeps the answers when nothing started, and after a reload", async () => {
    const { unmount } = openPlan(asking(), { start: busy });
    await heading();
    answer(first, "Mild.");
    fireEvent.click(update());
    expect((await screen.findByRole("alert")).textContent).toContain("already has a task running");
    unmount();
    openPlan(asking());
    await heading();
    expect(box(first).value).toBe("Mild.");
    expect(update().disabled).toBe(false);
  });

  it("can send again when the task can't be found", async () => {
    sessionStorage.setItem(
      `learn-rig.plan-answers:${response().rig.uuid}`,
      JSON.stringify({
        answers: { [first]: "Mild." },
        sent: { job: "01ARZ3NDEKTSV4RRFFQ69G5FZZ", answers: { [first]: "Mild." } },
      }),
    );
    openPlan(asking());
    await heading();
    await waitFor(() => expect(update().disabled).toBe(false));
  });

  it("reminds the learner of answers that weren't sent before approving", async () => {
    openPlan(asking());
    await heading();
    expect(screen.queryByText(/the agent hasn't seen/)).toBeNull();
    answer(first, "Mild.");
    expect(screen.getByText(/You have 1 answer the agent hasn't seen/)).toBeTruthy();
    expect(button("Approve and build").disabled).toBe(false);
  });

  it("works without the web for a draft based on private sources", async () => {
    const { sent } = openWithTask(
      { ...asking(), openWeb: { private: true, names: [] } },
      { op: "revise" },
    );
    await heading();
    answer(first, "Mild.");
    fireEvent.click(update());
    await waitFor(() => expect(sent()[0]?.[1].args).toMatchObject({ noResearch: true }));
  });

  it("plans changes to review for an approved course", async () => {
    const { sent } = openWithTask(asking(approved), { op: "revise" });
    await heading();
    answer(first, "Mild.");
    fireEvent.click(screen.getByRole("checkbox", { name: "Search the web for good sources" }));
    fireEvent.click(button("Plan these changes"));
    await waitFor(() =>
      expect(sent()[0]?.[1].args).toEqual({
        note: `Answer to "${first}": Mild.`,
        noResearch: true,
      }),
    );
  });

  it("isn't shown without questions", async () => {
    openPlan(response());
    await heading();
    expect(screen.queryByText("Questions for you")).toBeNull();
  });
});

describe("the request with every answer", () => {
  const long = (n: number) => `${n} ${"why ".repeat(124)}`.trim();
  it("shortens long questions, never an answer", () => {
    const questions = [1, 2, 3, 4, 5].map(long);
    const answers = Object.fromEntries(
      questions.map((question, n) => [question, "yes ".repeat(40) + n]),
    );
    const note = answersNote(questions, answers);
    expect(note.length).toBeLessThanOrEqual(2000);
    for (const text of Object.values(answers)) expect(note).toContain(text);
    expect(note).toContain('…": ');
  });

  it("says so when the answers alone are too long", async () => {
    const { sent } = openPlan(response({ plan: { questions: ["Why?"] } }));
    await heading();
    fireEvent.change(screen.getByLabelText("Why?"), { target: { value: "a".repeat(2000) } });
    expect(screen.getByRole("alert").textContent).toMatch(
      /^Your answers are \d+ characters too long/,
    );
    expect(button("Update the plan").disabled).toBe(true);
    expect(sent()).toEqual([]);
  });
});

describe("sites that wait for approval", () => {
  const waiting = [
    site("a.example.org", { state: "waiting" }),
    site("b.example.org", { state: "waiting" }),
  ];
  const changed = response({
    plan: { ...approved, siteAccess: waiting },
  });
  const section = () => screen.getByRole("region", { name: "Changes ready for your review" });

  it("are listed, and one button approves them", async () => {
    const { end, sent } = openWithTask(changed, { op: "approve" });
    await heading();
    expect(
      within(section()).getByText("Allow 2 new sites: a.example.org, b.example.org"),
    ).toBeTruthy();
    expect(screen.getByTestId("plan-state").textContent).toBe("Changes to review");
    expect(document.querySelectorAll('[data-variant="primary"]')).toHaveLength(1);
    fireEvent.click(button("Approve changes"));
    await waitFor(() => expect(status()).toContain("Approving the changes…"));
    expect(sent()[0]?.[1]).toMatchObject({ op: "approve", args: {} });
    end("succeeded", response({ plan: approved }));
    await waitFor(() => expect(status()).toContain("Changes approved."));
    expect(screen.queryByText("Changes ready for your review")).toBeNull();
    expect(button("Build this course").disabled).toBe(false);
  });

  it("say when the approval failed", async () => {
    const { end } = openWithTask(changed, { op: "approve" });
    await heading();
    fireEvent.click(button("Approve changes"));
    await waitFor(() => expect(status()).toContain("Approving"));
    end("failed");
    await waitFor(() => expect(status()).toContain("The changes could not be approved."));
  });

  it("can be sites alone", async () => {
    openPlan(response({ plan: { ...approved, siteAccess: waiting.slice(0, 1) } }));
    await heading();
    expect(within(section()).getByText("Allow 1 new site: a.example.org")).toBeTruthy();
  });

  it("have no button while the course is being built", async () => {
    openPlan({ ...changed, build });
    await heading();
    expect(section()).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve changes" })).toBeNull();
  });
});

describe("finding sources", () => {
  const start = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Find sources" }));
    await waitFor(() => expect(status()).toContain("Finding sources, chapter by chapter."));
  };
  const none = { topic: "soil", title: "Topic soil", reason: "no-source" as const, thin: 0 };

  it("is offered by a card when nothing is planned", async () => {
    const { end, sent } = openWithTask(response({ plan: { researched: false } }), {
      op: "research",
    });
    expect(await screen.findByText("No sources planned yet")).toBeTruthy();
    expect(screen.queryByText("Needs your attention")).toBeNull();
    expect(button("Approve and build").disabled).toBe(false);
    await start();
    expect(sent()[0]?.[1]).toMatchObject({ op: "research", args: {} });
    end("succeeded", response(), { decision: "pending" });
    await waitFor(() =>
      expect(status()).toContain("Sources added. Check them before you continue."),
    );
    expect(button("Undo")).toBeTruthy();
    expect(screen.queryByText("No sources planned yet")).toBeNull();
  });

  it("works for an approved course too, whose new sites then wait", async () => {
    const { end } = openWithTask(response({ plan: { ...approved, researched: false } }), {
      op: "research",
    });
    await start();
    end(
      "succeeded",
      response({ plan: { ...approved, siteAccess: [site("a.org", { state: "waiting" })] } }),
    );
    expect(await screen.findByRole("button", { name: "Approve changes" })).toBeTruthy();
  });

  it("is offered where a topic has none, and says what is still short", async () => {
    const { end } = openWithTask(response({ plan: { attention: [none] } }), { op: "research" });
    await start();
    end("succeeded");
    await waitFor(() =>
      expect(status()).toContain("Sources added, but some topics still need one."),
    );
  });

  it("isn't offered for a topic with one source", async () => {
    openPlan(response({ plan: { attention: [{ ...none, reason: "one-source" }] } }));
    await heading();
    expect(screen.queryByRole("button", { name: "Find sources" })).toBeNull();
  });

  it("shows what was saved, also when it failed", async () => {
    const { end } = openWithTask(response({ plan: { researched: false } }), { op: "research" });
    await start();
    end("failed", response({ plan: { siteAccess: [site("found.example.org")] } }), {
      decision: "pending",
    });
    await waitFor(() => expect(status()).toContain("Sources could not be found this time."));
    expect(screen.getByText("found.example.org")).toBeTruthy();
    expect(button("Undo")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open task" })).toBeTruthy();
  });
});
