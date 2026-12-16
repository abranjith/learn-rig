import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { BridgeCallout } from "../../../src/features/reader/bridge-callout.js";
import { detail } from "../../support/fake-api.js";

it("shows the active mapping, boundaries and cited records", () => {
  const onCite = vi.fn();
  render(
    <MemoryRouter>
      <BridgeCallout
        rig={detail}
        current
        onCite={onCite}
        bridge={{
          id: "intro",
          mappings: [
            {
              rows: [
                { id: "row", from: "Known", to: "New", note: "Mapping note", cite: ["reference"] },
              ],
            },
          ],
          falseFriends: [{ text: "Different meaning" }],
          breaks: [{ text: "Only in the first case" }],
          links: [],
        }}
      />
    </MemoryRouter>,
  );
  expect(screen.getByText("Known")).toBeTruthy();
  expect(screen.getByText("Mapping note")).toBeTruthy();
  expect(screen.getByText("Different meaning")).toBeTruthy();
  expect(screen.getByText("Only in the first case")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Sources for this step: 1" }));
  expect(onCite).toHaveBeenCalledWith(["reference"]);
});

it("omits the callout when no bridge is active", () => {
  const { container } = render(
    <MemoryRouter>
      <BridgeCallout rig={detail} current bridge={null} onCite={vi.fn()} />
    </MemoryRouter>,
  );
  expect(container.children).toHaveLength(0);
});
