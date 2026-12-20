import type { Arena, NodeDetail } from "@learn-rig/contract";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { bossHeading } from "../../../src/features/arena/boss-heading.js";
import { cliCommand, opLabel } from "../../../src/features/jobs/describe.js";
import { MapNode, MapRig } from "../../../src/features/map/map-node.js";
import { challenge as scenarioPath } from "../../../src/routes/paths.js";
import { detail, fakeApi, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const boss = {
  id: "first-boss",
  title: "First review",
  role: "boss" as const,
  requires: [],
  retired: false,
};
const bossDetail = {
  ...detail,
  curriculum: {
    ...detail.curriculum,
    tracks: [
      {
        ...detail.curriculum.tracks[0],
        nodes: [...(detail.curriculum.tracks[0]?.nodes ?? []), boss],
      },
      {
        id: "track-two",
        title: "Second track",
        retired: false,
        nodes: [{ ...boss, id: "second-boss", title: "Second review" }],
      },
    ],
  },
} as typeof detail;

const arena: Arena = {
  mentor: { name: "Guide", voice: "plain" },
  boss: { flavor: "Prove it on a real design.", noun: "review" },
  tracks: [
    {
      trackId: "track-one",
      title: "First track",
      boss: { nodeId: "first-boss", title: "First review", mastery: "applied" },
      scenarios: [
        {
          id: "sc-one",
          title: "Design one",
          maxScore: 6,
          passPoints: 4,
          status: "passed",
          best: { score: 5, maxScore: 6 },
          attempts: 2,
        },
        {
          id: "sc-two",
          title: "Design two",
          maxScore: 4,
          passPoints: 3,
          status: "grading",
          attempts: 1,
        },
        {
          id: "sc-three",
          title: "Design three",
          maxScore: 4,
          passPoints: 3,
          status: "new",
          attempts: 0,
        },
        {
          id: "sc-four",
          title: "Design four",
          maxScore: 4,
          passPoints: 3,
          status: "in_progress",
          attempts: 1,
        },
        {
          id: "sc-five",
          title: "Design five",
          maxScore: 4,
          passPoints: 3,
          status: "not_passed",
          best: { score: 1, maxScore: 4 },
          attempts: 1,
        },
      ],
    },
    {
      trackId: "track-two",
      title: "Second track",
      boss: { nodeId: "second-boss", title: "Second review", mastery: "unseen" },
      scenarios: [],
    },
  ],
  counts: { bosses: 2, passed: 1 },
};

function serve({
  data = arena,
  rigDetail = bossDetail,
  nodeDetail,
}: {
  data?: Arena;
  rigDetail?: typeof detail;
  nodeDetail?: NodeDetail;
} = {}) {
  return fakeApi((url) => {
    const path = url.pathname;
    if (path === "/api/settings") return Response.json(settings);
    if (path.endsWith("/arena")) return Response.json(data);
    if (path.endsWith("/flags")) return Response.json([]);
    if (path.includes("/nodes/") && nodeDetail) return Response.json(nodeDetail);
    if (path.endsWith("/jobs")) return Response.json({ jobs: [] });
    return Response.json(rigDetail);
  });
}

describe("the arena list", () => {
  it("shows the heading, the counts and every scenario's status", async () => {
    serve();
    renderShell(`/courses/${rig.uuid}/challenges`);
    expect(await screen.findByRole("heading", { level: 1, name: "Challenges" })).toBeTruthy();
    expect(screen.getByText("Prove it on a real design.")).toBeTruthy();
    expect(screen.getByText(/1 of 2 passed/)).toBeTruthy();
    const first = screen.getByRole("region", { name: "First review" });
    expect(within(first).getByText("Mastered")).toBeTruthy();
    const cards = within(first).getAllByRole("listitem");
    expect(cards.map((card) => card.querySelector("[data-status]")?.textContent)).toEqual([
      "Passed",
      "Checking your answer…",
      "New",
      "In progress",
      "Not passed yet",
    ]);
    expect(within(cards[0] as HTMLElement).getByText("Best 5 / 6")).toBeTruthy();
    expect(within(cards[0] as HTMLElement).getByText(/2 attempts/)).toBeTruthy();
    expect(within(cards[2] as HTMLElement).queryByText(/Best/)).toBeNull();
    expect(within(first).getByRole("link", { name: "Design one" }).getAttribute("href")).toBe(
      scenarioPath(rig.uuid, "sc-one"),
    );
  });

  it("offers boss scenarios for an empty boss only when the curriculum is approved", async () => {
    serve();
    renderShell(`/courses/${rig.uuid}/challenges`);
    const second = await screen.findByRole("region", { name: "Second review" });
    expect(within(second).getByText("No challenges yet")).toBeTruthy();
    fireEvent.click(within(second).getByRole("button", { name: "Add challenges" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Add challenges" })).toBeTruthy();
    expect(
      (
        within(dialog).getByRole("checkbox", { name: "Second track" }) as HTMLInputElement
      ).getAttribute("data-state") ?? "",
    ).toBe("checked");
  });

  it("hides the button for a proposed curriculum", async () => {
    serve({
      rigDetail: { ...bossDetail, curriculum: { ...bossDetail.curriculum, status: "proposed" } },
    });
    renderShell(`/courses/${rig.uuid}/challenges`);
    const second = await screen.findByRole("region", { name: "Second review" });
    expect(within(second).queryByRole("button", { name: "Add challenges" })).toBeNull();
  });

  it("focuses the boss named in ?boss=", async () => {
    serve();
    renderShell(`/courses/${rig.uuid}/challenges?boss=second-boss`);
    const second = await screen.findByRole("region", { name: "Second review" });
    await waitFor(() => expect(document.activeElement).toBe(second));
  });

  it("says when the rig has no bosses, and names bosses without a noun", async () => {
    serve({
      data: { ...arena, boss: { flavor: "f" }, tracks: [], counts: { bosses: 0, passed: 0 } },
    });
    renderShell(`/courses/${rig.uuid}/challenges`);
    expect(await screen.findByRole("heading", { level: 1, name: "Challenges" })).toBeTruthy();
    expect(screen.getByText("This course has no challenges yet.")).toBeTruthy();
  });

  it("explains an unavailable rig", async () => {
    serve({
      rigDetail: {
        ...rig,
        availability: "missing",
        problems: { errors: 0, warnings: 0, sample: [] },
      } as never,
    });
    renderShell(`/courses/${rig.uuid}/challenges`);
    expect(await screen.findByText(/Open this course from Home/)).toBeTruthy();
  });
});

describe("links to the arena", () => {
  it("links boss topics to their arena section", async () => {
    serve();
    renderShell(`/courses/${rig.uuid}#track-track-one`);
    const link = await screen.findByRole("link", { name: "Challenge: First review" });
    expect(link.getAttribute("href")).toBe(`/courses/${rig.uuid}/challenges?boss=first-boss`);
    expect(screen.getByRole("link", { name: "First topic" }).getAttribute("href")).toContain(
      "/topics/first-topic",
    );
  });

  it("shows the arena card on the rig home once a boss has scenarios", async () => {
    serve();
    renderShell(`/courses/${rig.uuid}`);
    const card = await screen.findByTestId("arena-card");
    expect(within(card).getByText("Reviews: 1 of 2 passed")).toBeTruthy();
    expect(within(card).getByRole("link", { name: "Challenges" }).getAttribute("href")).toBe(
      `/courses/${rig.uuid}/challenges`,
    );
  });

  it("leaves the card out when no boss has scenarios", async () => {
    serve({ data: { ...arena, tracks: arena.tracks.slice(1) } });
    renderShell(`/courses/${rig.uuid}`);
    expect(await screen.findByRole("heading", { level: 1, name: detail.title })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId("arena-card")).toBeNull();
  });

  it("lists a boss node's scenarios in the reader", async () => {
    serve({
      nodeDetail: {
        ...node,
        ...boss,
        canonicalId: boss.id,
        requestedId: boss.id,
        layers: [],
        practice: { follow_up: 0, flashcard: 0, scenario: 5 },
      },
    });
    renderShell(`/courses/${rig.uuid}/topics/first-boss`);
    expect(await screen.findByText(/5 challenges/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open challenges" }).getAttribute("href")).toBe(
      `/courses/${rig.uuid}/challenges?boss=first-boss`,
    );
    expect((await screen.findByRole("link", { name: "Design two" })).getAttribute("href")).toBe(
      scenarioPath(rig.uuid, "sc-two"),
    );
  });

  it.each([true, false])("opens a boss with revealed=%s", async (revealed) => {
    const topic = {
      revealed,
      trackTitle: "Chapter",
      id: "first-boss",
      title: "First review",
      role: "boss" as const,
      mastery: "unseen" as const,
      levels: ["L0"],
      written: [],
    };
    const router = createMemoryRouter(
      [
        {
          path: "/",
          element: (
            <ReactFlowProvider>
              <MapRig.Provider value={rig.uuid}>
                <MapNode
                  {...({ id: "first-boss", data: { topic } } as unknown as Parameters<
                    typeof MapNode
                  >[0])}
                />
              </MapRig.Provider>
            </ReactFlowProvider>
          ),
        },
        { path: "*", element: <p>elsewhere</p> },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);
    fireEvent.click(
      screen.getByRole("button", {
        name: revealed ? /Challenge: First review/ : /Hidden topic/,
      }),
    );
    await waitFor(() =>
      expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(
        `/courses/${rig.uuid}/challenges?boss=first-boss`,
      ),
    );
  });
});

describe("grade jobs", () => {
  it("labels and describes a grade job without answer text", () => {
    expect(opLabel("grade")).toBe("Check answer");
    expect(cliCommand("paper", "grade", { scenario: "sc-one", submission: 3, round: 1 })).toBe(
      "rig grade paper --scenario sc-one --submission <file>",
    );
  });

  it.each([
    ["review", "Reviews"],
    ["boss", "Challenges"],
    ["", "Challenges"],
    [undefined, "Challenges"],
  ])("names the noun %s as %s", (noun, heading) => {
    expect(bossHeading(noun)).toBe(heading);
  });
});
