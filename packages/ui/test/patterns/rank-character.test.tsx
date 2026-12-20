import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, it } from "vitest";
import { RankCharacter, type RankCharacterHandle } from "../../src/index.ts";

afterEach(cleanup);
it("draws all stages with token colours and optional names", () => {
  for (const stage of ["seed", "sprout", "sapling", "bloom", "grove"] as const) {
    const view = render(<RankCharacter stage={stage} size="sm" motion="still" />);
    const svg = view.container.querySelector("svg");
    expect(svg?.dataset.stage).toBe(stage);
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("width")).toBe("32");
    expect(svg?.dataset.playing).toBeUndefined();
    expect(svg?.outerHTML).not.toMatch(/#|rgb\(/);
    view.rerender(<RankCharacter stage={stage} size="md" motion="hover" label={stage} />);
    expect(view.getByRole("img", { name: stage }).getAttribute("width")).toBe("96");
    view.unmount();
  }
});
it("restarts on growth or cheer", async () => {
  const ref = createRef<RankCharacterHandle>();
  const view = render(<RankCharacter stage="seed" size="lg" motion="auto" ref={ref} />);
  expect(view.container.querySelector("[data-playing]")?.getAttribute("width")).toBe("170");
  view.rerender(<RankCharacter stage="bloom" size="lg" motion="auto" ref={ref} />);
  const svg = view.container.querySelector("svg");
  expect(svg?.dataset.playing).toBe("");
  if (svg) fireEvent(svg, new Event("animationend", { bubbles: true }));
  expect(svg?.dataset.playing).toBeUndefined();
  ref.current?.play();
  await waitFor(() => expect(svg?.dataset.playing).toBe(""));
});
