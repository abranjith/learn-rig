import { XpRing } from "../../src/index.ts";

const values = [-1, 0.42, 2];

import { render } from "@testing-library/react";
import { expect, it } from "vitest";

it("Show progress to the next level", () => {
  const view = render(
    <>
      {values.map((value) => (
        <XpRing key={value} label="Level progress" value={value}>
          XP
        </XpRing>
      ))}
    </>,
  );
  expect(
    view
      .getAllByRole("img", { name: "Level progress" })
      .map((n) => n.querySelector<SVGElement>(".lr-ring")?.style.getPropertyValue("--lr-xp-ring")),
  ).toEqual(["0", "0.42", "1"]);
});
