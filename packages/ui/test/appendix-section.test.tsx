import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AppendixSection } from "../src/index.ts";

afterEach(cleanup);
it("toggles native grouped details", () => {
  const { container } = render(
    ["a", "b"].map((title) => (
      <AppendixSection
        key={title}
        icon="info"
        tone="neutral"
        title={title}
        name="group"
        hint="Hint"
      >
        Text
      </AppendixSection>
    )),
  );
  for (const summary of container.querySelectorAll("summary")) {
    fireEvent.click(summary);
    expect(summary.parentElement?.hasAttribute("open")).toBe(true);
    expect(container.querySelectorAll("details[open]")).toHaveLength(1);
  }
});
