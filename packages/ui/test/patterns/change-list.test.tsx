import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  CHANGE_STATUS_STYLE,
  ChangeGroup,
  ChangeItem,
  ChangeList,
  type ChangeTone,
} from "../../src/index.ts";

const tones = Object.keys(CHANGE_STATUS_STYLE) as ChangeTone[];

describe("ChangeList", () => {
  it("names the list, and shows each group's title, state and size", () => {
    render(
      <ChangeList label="Changes by chapter">
        <ChangeGroup title="Soil" status={{ tone: "new", label: "New" }} count="1 topic">
          <ChangeItem title="Compost" />
        </ChangeGroup>
        <ChangeGroup title="Pots" count="2 topics">
          <ChangeItem title="Glazes" />
          <ChangeItem title="Drainage" />
        </ChangeGroup>
      </ChangeList>,
    );
    const list = screen.getByRole("list", { name: "Changes by chapter" });
    const groups = [...list.children].map((group) => within(group as HTMLElement));
    expect(groups.map((group) => group.getByRole("heading", { level: 3 }).textContent)).toEqual([
      "Soil",
      "Pots",
    ]);
    expect(groups[0]?.getByText("New")).toBeTruthy();
    expect(groups[0]?.getByText("1 topic")).toBeTruthy();
    expect(groups[1]?.getByText("2 topics")).toBeTruthy();
  });

  it("uses a native disclosure, closed unless asked, with the group's controls outside it", () => {
    const { container } = render(
      <ChangeList label="Changes">
        <ChangeGroup title="Soil" count="1 topic" actions={<button type="button">Remove</button>}>
          <ChangeItem title="Compost" />
        </ChangeGroup>
        <ChangeGroup title="Pots" count="1 topic" defaultOpen>
          <ChangeItem title="Glazes" />
        </ChangeGroup>
      </ChangeList>,
    );
    const details = [...container.querySelectorAll("details")];
    expect(details.map(({ open }) => open)).toEqual([false, true]);
    // The browser opens a native summary with Enter and Space, and makes it a tab stop.
    for (const { firstElementChild } of details) expect(firstElementChild?.tagName).toBe("SUMMARY");
    expect(screen.getByRole("button", { name: "Remove" }).closest("details")).toBeNull();
  });
});

describe("ChangeItem", () => {
  it.each(tones)("says %s in words, with an icon beside it", (tone) => {
    const { container } = render(
      <ul>
        <ChangeItem title="Compost" status={{ tone, label: `Label ${tone}` }} />
      </ul>,
    );
    const chip = within(container).getByText(`Label ${tone}`);
    expect(chip.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelectorAll("[data-slot=badge]")).toHaveLength(1);
  });

  it("shows only a title without a state or details", () => {
    const { container } = render(
      <ul>
        <ChangeItem title="Compost" />
      </ul>,
    );
    expect(container.querySelector("li")?.textContent).toBe("Compost");
    expect(container.querySelector("[data-slot=badge]")).toBeNull();
  });

  it("lets long titles and details wrap", () => {
    const { container } = render(
      <ul>
        <ChangeItem title={"a".repeat(200)} detail={"b".repeat(200)} />
      </ul>,
    );
    const page = within(container);
    expect(page.getByText("a".repeat(200)).className).toContain("break-words");
    expect(page.getByText("b".repeat(200)).className).toContain("break-words");
  });
});
