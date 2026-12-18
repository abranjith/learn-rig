import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_RUBRIC_LABELS,
  MentorMessage,
  type RubricDimension,
  RubricScore,
} from "../../src/index.ts";

afterEach(cleanup);

const DIMENSIONS: readonly RubricDimension[] = [
  {
    id: "isolation",
    label: "Isolation",
    score: 2,
    maxScore: 3,
    properties: [
      {
        id: "private-tiers",
        text: "Tiers are private.",
        points: 2,
        met: true,
        evidence: [
          { section: "layout", quote: "<script>alert(1)</script> private subnets" },
          { followUp: 2, quote: "only the balancer" },
          { section: "unknown", quote: "a quote from an unlabeled section" },
        ],
      },
      { id: "public-lb", text: null, points: 1, met: false },
    ],
  },
  {
    id: "routing",
    label: "Routing",
    score: 1,
    maxScore: 1,
    properties: [{ id: "egress", text: "A path out.", points: 1, met: true, carried: true }],
  },
];

function renderScore(passed: boolean) {
  return render(
    <RubricScore
      dimensions={DIMENSIONS}
      score={3}
      maxScore={4}
      passPoints={3}
      passed={passed}
      sectionLabels={{ layout: "Network layout" }}
    />,
  );
}

describe("RubricScore", () => {
  it("shows the total, the pass mark and a passed badge with an icon", () => {
    const { container } = renderScore(true);
    expect(screen.getByText("3 / 4 points · pass mark 3")).toBeTruthy();
    const badge = container.querySelector('[data-slot="badge"]');
    expect(badge?.textContent).toBe("Passed");
    expect(badge?.getAttribute("data-tone")).toBe("success");
    expect(badge?.querySelector("svg")).toBeTruthy();
  });

  it("says not passed in words, not only color", () => {
    const { container } = renderScore(false);
    const badge = container.querySelector('[data-slot="badge"]');
    expect(badge?.textContent).toBe("Not passed");
    expect(badge?.getAttribute("data-tone")).toBe("warning");
    expect(
      container.querySelector('[data-pattern="rubric-score"]')?.getAttribute("data-passed"),
    ).toBe("false");
  });

  it("gives every dimension a labeled progress bar with its score", () => {
    renderScore(true);
    const bars = screen.getAllByRole("progressbar");
    expect(bars.map((bar) => bar.getAttribute("aria-label"))).toEqual([
      "Isolation score",
      "Routing score",
    ]);
    expect(
      bars.map((bar) => [bar.getAttribute("aria-valuenow"), bar.getAttribute("aria-valuemax")]),
    ).toEqual([
      ["2", "3"],
      ["1", "1"],
    ]);
    expect(screen.getByText("2 / 3")).toBeTruthy();
  });

  it("marks met and missed properties with words and icons, and hides missed texts", () => {
    const { container } = renderScore(true);
    const met = container.querySelector('[data-property="private-tiers"]') as HTMLElement;
    const missed = container.querySelector('[data-property="public-lb"]') as HTMLElement;
    expect(within(met).getByText("Met")).toBeTruthy();
    expect(within(met).getByText("· 2 points")).toBeTruthy();
    expect(met.querySelector("svg")).toBeTruthy();
    expect(within(missed).getByText("Missed")).toBeTruthy();
    expect(within(missed).getByText("· 1 point")).toBeTruthy();
    expect(within(missed).getByText(DEFAULT_RUBRIC_LABELS.hidden)).toBeTruthy();
  });

  it("labels carried properties and the source of each quote", () => {
    const { container } = renderScore(true);
    const carried = container.querySelector('[data-property="egress"]') as HTMLElement;
    expect(within(carried).getByText("· from round 1")).toBeTruthy();
    const quotes = container.querySelectorAll("blockquote");
    expect(quotes).toHaveLength(3);
    expect([...container.querySelectorAll("figcaption")].map((c) => c.textContent)).toEqual([
      "Network layout",
      "Follow-up 2",
      "unknown",
    ]);
  });

  it("renders quotes as text", () => {
    const { container } = renderScore(true);
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText("<script>alert(1)</script> private subnets")).toBeTruthy();
  });

  it("uses custom labels", () => {
    render(
      <RubricScore
        dimensions={DIMENSIONS}
        score={3}
        maxScore={4}
        passPoints={3}
        passed
        labels={{ passed: "Bestanden", hidden: "Verborgen" }}
      />,
    );
    expect(screen.getByText("Bestanden")).toBeTruthy();
    expect(screen.getByText("Verborgen")).toBeTruthy();
  });
});

describe("MentorMessage", () => {
  it("is a named group with the mentor's initial, name and caption", () => {
    const { container } = render(
      <MentorMessage name="ada" caption="Round 1 feedback">
        Hello
      </MentorMessage>,
    );
    const group = screen.getByRole("group", { name: "Message from ada" });
    expect(within(group).getByText("ada")).toBeTruthy();
    expect(within(group).getByText("Round 1 feedback")).toBeTruthy();
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe("A");
  });

  it("splits plain text into paragraphs on blank lines, as text", () => {
    const { container } = render(
      <MentorMessage name="Ada">{"One.\n\n  <b>Two</b>\n \nThree."}</MentorMessage>,
    );
    expect([...container.querySelectorAll("p")].map((p) => p.textContent)).toEqual([
      "One.",
      "<b>Two</b>",
      "Three.",
    ]);
    expect(container.querySelector("b")).toBeNull();
  });

  it("renders given elements as they are, and copes with an empty name", () => {
    render(
      <MentorMessage name=" ">
        <ul>
          <li>a point</li>
        </ul>
      </MentorMessage>,
    );
    expect(screen.getByRole("listitem").textContent).toBe("a point");
    expect(screen.getByRole("group").getAttribute("aria-label")).toBe("Message from  ");
  });
});
