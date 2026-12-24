import type { SiteRequestView } from "@learn-rig/contract";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { focusAfterAnswer, requestId } from "../../../src/features/plan/edits.js";
import { taskText } from "../../../src/features/plan/plan-status.js";
import * as paths from "../../../src/routes/paths.js";
import { build, detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { jobFixture } from "../jobs/fixtures.js";
import {
  approved,
  fakeSocket,
  heading,
  ids,
  openPlan,
  openWithTask,
  planUrl,
  response,
  status,
  update,
} from "./fixture.js";

const lesson = (
  node: string,
  extra: Partial<SiteRequestView["lessons"][number]> = {},
): SiteRequestView["lessons"][number] => ({
  node,
  title: `Topic ${node}`,
  level: "L0",
  reason: `Facts about ${node}.`,
  written: true,
  ...extra,
});
const site = (host: string, extra: Partial<SiteRequestView> = {}): SiteRequestView => ({
  target: { type: "site", host },
  state: "open",
  lessons: [lesson("soil")],
  ...extra,
});
const page: SiteRequestView = {
  target: { type: "page", url: "https://ask.example.org/a", node: "soil" },
  state: "open",
  lessons: [lesson("soil")],
};
const course = (...siteRequests: SiteRequestView[]) => response({ plan: approved, siteRequests });
const section = () => within(screen.getByRole("region", { name: "Site requests" }));
const press = (name: string) => fireEvent.click(section().getByRole("button", { name }));
const answers = (target: object, answer: string) => ({
  args: { edits: [{ type: "answer-request", target, answer }] },
});

describe("site requests", () => {
  it("aren't mentioned when there are none", async () => {
    openPlan(course());
    await heading();
    expect(screen.queryByText("Site requests")).toBeNull();
  });

  it("list one site from several lessons once, with each reason as text", async () => {
    openPlan(
      course(
        site("ask.example.org", {
          lessons: [
            lesson("soil", { reason: "<b>Prices</b>" }),
            lesson("air", { level: "L1", written: false }),
          ],
        }),
      ),
    );
    await heading();
    expect(section().getByText("2 lessons asked for ask.example.org")).toBeTruthy();
    expect(section().getByText("Topic soil, Start: <b>Prices</b>")).toBeTruthy();
    expect(
      section().getByText("Topic air, Explore: Facts about air. · Not written yet"),
    ).toBeTruthy();
    expect(
      section()
        .getAllByRole("button")
        .map(({ textContent }) => textContent),
    ).toEqual(["Allow this site", "Don't allow"]);
    expect(document.querySelectorAll('[data-variant="primary"]')).toHaveLength(1);
  });

  it("come right after what needs attention, with and without changes", async () => {
    const attention = [{ topic: "soil", title: "Topic soil", reason: "one-source", thin: 0 }];
    openPlan(
      response({
        plan: { ...approved, attention: attention as never },
        siteRequests: [site("ask.example.org")],
      }),
    );
    await heading();
    const text = document.querySelector("main")?.textContent ?? "";
    const at = ["Needs your attention", "Site requests", "Sites this course may read"].map((item) =>
      text.indexOf(item),
    );
    expect(at).toEqual(at.toSorted((a, b) => a - b));
    expect(at[0]).toBeGreaterThan(0);
  });

  it("show once while changes wait", async () => {
    openPlan(response({ plan: approved, update, siteRequests: [site("ask.example.org")] }));
    await heading();
    expect(screen.getAllByText("Site requests")).toHaveLength(1);
  });

  it.each([
    ["Allow this site", "allow", "Site allowed."],
    ["Don't allow", "refuse", "Site not allowed."],
  ])("%s answers for every lesson, and says so", async (name, answer, toast) => {
    const target = { type: "site", host: "ask.example.org" };
    const { end, sent } = openWithTask(
      course(site("ask.example.org"), site("b.example.org")),
      answers(target, answer),
    );
    await heading();
    press(`${name}: ask.example.org`);
    await waitFor(() => expect(status()).toContain("Saving"));
    expect(sent().map(([, body]) => body)).toEqual([
      { op: "plan-edit", rig: rig.uuid, args: answers(target, answer).args },
    ]);
    end("succeeded", course(site("b.example.org")));
    expect(await screen.findByText(toast)).toBeTruthy();
    expect(section().queryByText(/ask\.example\.org/)).toBeNull();
    // Allowing alone rewrites nothing.
    expect(sent()).toHaveLength(1);
  });

  it("offer a page with its address in a course that names pages", async () => {
    const { end, sent } = openWithTask(course(page), answers(page.target, "allow"));
    await heading();
    expect(section().getByText("Topic soil asked for this page")).toBeTruthy();
    const link = section().getByRole("link", { name: /ask\.example\.org/ });
    expect(link.getAttribute("rel")).toContain("noopener");
    press("Add this page: https://ask.example.org/a");
    await waitFor(() => expect(status()).toContain("Opening the page"));
    expect(sent()[0]?.[1].args).toEqual(answers(page.target, "allow").args);
    end("succeeded", course());
    expect(await screen.findByText("Page added.")).toBeTruthy();
  });

  it("stay open when the page can't be opened, and say so", async () => {
    const { end, state } = openWithTask(course(page), answers(page.target, "allow"));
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
    await heading();
    press("Add this page: https://ask.example.org/a");
    await waitFor(() => expect(status()).toContain("Opening"));
    end("failed");
    await waitFor(() =>
      expect(status()).toContain("This page could not be opened, so it was not added."),
    );
    expect(section().getByRole("button", { name: /^Add this page/ })).toBeTruthy();
    expect(screen.queryByText("Page added.")).toBeNull();
  });

  it("don't link an address that isn't safe", async () => {
    openPlan(
      course({ ...page, target: { type: "page", url: "javascript:alert(1)", node: "soil" } }),
    );
    await heading();
    expect(section().getByText("javascript:alert(1)")).toBeTruthy();
    expect(section().queryByRole("link")).toBeNull();
  });
});

describe("lessons written without a site that is allowed now", () => {
  const ready = site("ask.example.org", {
    state: "ready",
    lessons: [lesson("soil"), lesson("air"), lesson("soil", { level: "L1" })],
  });

  it("are rewritten depth by depth, only when asked", async () => {
    const { sent, router } = openWithTask(course(ready), { op: "author" });
    await heading();
    expect(
      section().getByText("ask.example.org is allowed now. These lessons were written without it."),
    ).toBeTruthy();
    expect(
      section().getByRole("button", { name: "Rewrite 1 lesson at Explore: ask.example.org" }),
    ).toBeTruthy();
    press("Rewrite 2 lessons at Start: ask.example.org");
    await waitFor(() => expect(router.state.location.pathname).toBe(`/activity/${ids.edit}`));
    expect(sent()[0]?.[1]).toMatchObject({
      op: "author",
      args: { nodes: ["soil", "air"], level: "L0", regenerate: true },
    });
  });

  it("can stay as they are", async () => {
    const { sent } = openWithTask(course(ready), answers(ready.target, "dismiss"));
    await heading();
    press("Keep them as they are: ask.example.org");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1].args).toEqual(answers(ready.target, "dismiss").args);
  });

  it("wait while the course is being built", async () => {
    openPlan({ ...course(ready), build });
    await heading();
    expect(
      section()
        .getAllByRole<HTMLButtonElement>("button")
        .every(({ disabled }) => disabled),
    ).toBe(true);
  });
});

describe("after an answer", () => {
  it("focus goes to the next request, or to the heading", () => {
    const [a, b] = [site("a.org"), site("b.org")];
    expect(focusAfterAnswer(a.target, [a, b])[0]).toBe(requestId(b.target));
    expect(focusAfterAnswer(b.target, [a, b])[0]).toBe("site-requests");
  });

  it("the status knows that a page is being opened", () => {
    const plan = { status: "approved" as const, attention: [] };
    const job = { op: "plan-edit", status: "running" as const };
    expect(taskText({ ...job, ...answers(page.target, "allow") }, plan)).toContain("Opening");
    expect(taskText({ ...job, ...answers(page.target, "refuse") }, plan)).toContain("Saving");
  });

  it("moves to the section when the page was opened with its link", async () => {
    openPlan(course(site("ask.example.org")), { path: `${planUrl}#site-requests` });
    await heading();
    await waitFor(() => expect(document.activeElement?.id).toBe("site-requests"));
  });
});

describe("the link on other pages", () => {
  const show = async (path: string, requests: SiteRequestView[]) => {
    fakeApi(({ pathname }) => {
      if (pathname === "/api/settings") return Response.json(settings);
      if (pathname.endsWith("/plan")) return Response.json(course(...requests));
      if (pathname.endsWith("/flags") || pathname === "/api/jobs") return Response.json([]);
      if (pathname.startsWith("/api/jobs/"))
        return Response.json(jobFixture({ op: "build", build: { ...build, state: "finished" } }));
      return Response.json(detail);
    });
    renderShell(path);
  };
  it.each([paths.course(rig.uuid), paths.courseTools(rig.uuid), paths.activityTask(ids.edit)])(
    "leads from %s to the answers, and answers nothing itself",
    async (path) => {
      await show(path, [site("a.org"), site("b.org")]);
      const link = await screen.findByRole("link", { name: "2 site requests to answer" });
      expect(link.getAttribute("href")).toBe(`${planUrl}#site-requests`);
      expect(screen.queryByRole("button", { name: /^Allow this site/ })).toBeNull();
    },
  );

  it("isn't there without requests", async () => {
    await show(paths.courseTools(rig.uuid), []);
    await screen.findByRole("region", { name: "Write and improve" });
    expect(screen.queryByText(/to answer/)).toBeNull();
  });
});
