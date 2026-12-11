import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app.tsx";

afterEach(cleanup);

describe("App", () => {
  it("renders the learn-rig heading", () => {
    render(<App />);
    expect(screen.getByRole("heading", { level: 1, name: "learn-rig" })).toBeTruthy();
  });

  it("uses semantic token classes for the page surface", () => {
    render(<App />);
    expect(screen.getByRole("main").className).toContain("bg-surface");
  });
});
