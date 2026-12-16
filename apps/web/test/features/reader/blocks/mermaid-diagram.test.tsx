import { ThemeProvider } from "@learn-rig/ui";
import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MermaidDiagram } from "../../../../src/features/reader/blocks/mermaid-diagram.js";

const { initialize, draw } = vi.hoisted(() => ({
  initialize: vi.fn(),
  draw: vi.fn(async (id: string, code: string) => {
    if (code === "broken") throw new Error("parse");
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" id="${id}"><text>Example</text></svg>` };
  }),
}));
vi.mock("mermaid", () => ({ default: { initialize, render: draw } }));

it("inserts SVG using strict rendering and redraws with theme tokens", async () => {
  const { rerender } = render(
    <ThemeProvider theme="light" calm={false}>
      <MermaidDiagram code="flowchart TD" />
      <MermaidDiagram code="flowchart LR" />
    </ThemeProvider>,
  );
  const first = await screen.findByRole("img", { name: "flowchart TD" });
  await screen.findByRole("img", { name: "flowchart LR" });
  expect(first.querySelector("svg")).toBeTruthy();
  expect(new Set(draw.mock.calls.map(([id]) => id)).size).toBe(2);
  expect(initialize).toHaveBeenCalledWith(
    expect.objectContaining({ securityLevel: "strict", htmlLabels: false, theme: "base" }),
  );
  rerender(
    <ThemeProvider theme="dark" calm={false}>
      <MermaidDiagram code="flowchart TD" />
      <MermaidDiagram code="flowchart LR" />
    </ThemeProvider>,
  );
  await waitFor(() =>
    expect(initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ themeVariables: expect.objectContaining({ darkMode: true }) }),
    ),
  );
});

it("shows the diagram source when rendering fails", async () => {
  render(
    <ThemeProvider theme="light" calm={false}>
      <MermaidDiagram code="broken" />
    </ThemeProvider>,
  );
  expect(await screen.findByText(/could not be drawn/)).toBeTruthy();
  expect(screen.getByText("broken").tagName).toBe("PRE");
});
