import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { BridgeCallout } from "../../../src/features/reader/bridge-callout.js";
import { detail, layer } from "../../support/fake-api.js";

const bridge = {
  id: "intro",
  mappings: [
    {
      rows: [
        { id: "row", from: "Known", to: "New", note: "Mapping note", cite: ["reference"] },
        { id: "plain", from: "Plain", to: "Row", note: "", cite: [] },
      ],
    },
  ],
  falseFriends: [{ text: "Different meaning" }],
  breaks: [{ text: "Only in the first case" }],
  links: [],
};

it("shows the active mapping, boundaries and each row's sources", async () => {
  const onShowAllSources = vi.fn();
  render(
    <MemoryRouter>
      <BridgeCallout
        rig={detail}
        sources={layer.sources}
        onShowAllSources={onShowAllSources}
        bridge={bridge}
      />
    </MemoryRouter>,
  );
  expect(screen.getByText("Known")).toBeTruthy();
  expect(screen.getByText("Mapping note")).toBeTruthy();
  expect(screen.getByText("Different meaning")).toBeTruthy();
  expect(screen.getByText("Only in the first case")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /^Source/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Source 1: example.org/chapter" }));
  fireEvent.click(await screen.findByRole("button", { name: "See all sources" }));
  expect(onShowAllSources).toHaveBeenCalledOnce();
  expect(document.body.textContent).not.toContain("[1]");
});

it("asks for a comparison when none is active", () => {
  render(
    <MemoryRouter>
      <BridgeCallout rig={detail} sources={[]} bridge={null} />
    </MemoryRouter>,
  );
  expect(screen.getByText("Choose a comparison to see how these ideas connect.")).toBeTruthy();
});
