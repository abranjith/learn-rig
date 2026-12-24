import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { answerPrefix } from "../../../src/features/plan/ask-for-changes-dialog.js";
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

describe("answering a question", () => {
  const question = "Which climate do you garden in?";
  it("opens the request with the question", async () => {
    const { sent } = openWithTask(response({ plan: { questions: [question] } }), { op: "revise" });
    await heading();
    const answer = button(`Answer: ${question}`);
    answer.focus();
    fireEvent.click(answer);
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText(`The agent asks: ${question}`)).toBeTruthy();
    expect((await note()).value).toBe(`Answer to "${question}": `);
    expect(button("Send request").disabled).toBe(true);
    await type(`Answer to "${question}": A mild one.`);
    fireEvent.click(button("Send request"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1].args).toEqual({ note: `Answer to "${question}": A mild one.` });
  });

  it("doesn't lose a note that was typed before", async () => {
    openPlan(response({ plan: { questions: [question, "Second?"] } }));
    await heading();
    fireEvent.click(button("Ask for changes"));
    await type("Less theory.");
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(button(`Answer: ${question}`));
    expect((await note()).value).toBe(`Less theory.\n\nAnswer to "${question}": `);
  });

  it("replaces a question that wasn't answered", async () => {
    openPlan(response({ plan: { questions: [question, "Second?"] } }));
    await heading();
    fireEvent.click(button(`Answer: ${question}`));
    await note();
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(button("Answer: Second?"));
    await waitFor(async () => expect((await note()).value).toBe('Answer to "Second?": '));
  });

  it("shortens a long question, so there is room for the answer", () => {
    const prefix = answerPrefix("why ".repeat(600));
    expect(prefix.length).toBeLessThanOrEqual(1000);
    expect(prefix).toMatch(/…": $/);
  });
});

describe("changes that wait for approval", () => {
  const waiting = [
    site("a.example.org", { state: "waiting" }),
    site("b.example.org", { state: "waiting" }),
  ];
  const changed = response({
    plan: { ...approved, siteAccess: waiting },
    pendingChanges: [
      { type: "retire", id: "soil" },
      { type: "move", id: "water", toTrack: "two" },
    ],
  });
  const section = () => screen.getByRole("region", { name: "Changes ready for your review" });

  it("are sentences, and one button approves them", async () => {
    const { end, sent } = openWithTask(changed, { op: "approve" });
    await heading();
    const items = within(section()).getAllByRole("listitem");
    expect(items.map(({ textContent }) => textContent)).toEqual([
      "Remove “Topic soil”",
      "Move “Topic water” to Chapter two",
      "Allow 2 new sites: a.example.org, b.example.org",
    ]);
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
    expect(within(section()).getByRole("listitem").textContent).toBe(
      "Allow 1 new site: a.example.org",
    );
  });

  it("are ready after a request on an approved course", async () => {
    const { end } = openWithTask(response({ plan: approved }), { op: "revise" });
    await heading();
    fireEvent.click(button("Ask for changes"));
    await type("More.");
    fireEvent.click(button("Send request"));
    await waitFor(() => expect(status()).toContain("The agent is updating"));
    end("succeeded", changed);
    await waitFor(() => expect(status()).toContain("The changes are ready for you to review."));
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
