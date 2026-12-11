import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Text } from "../src/index.ts";

afterEach(cleanup);

describe("Text", () => {
  it("renders a paragraph by default with the foreground token class", () => {
    render(<Text>hello</Text>);
    const element = screen.getByText("hello");
    expect(element.tagName).toBe("P");
    expect(element.className).toBe("text-fg");
  });

  it("renders the requested element", () => {
    render(<Text as="h1">title</Text>);
    expect(screen.getByRole("heading", { level: 1, name: "title" })).toBeTruthy();
  });

  it("appends a caller className after the token class", () => {
    render(<Text className="font-bold">x</Text>);
    expect(screen.getByText("x").className).toBe("text-fg font-bold");
  });

  it("passes other props through to the element", () => {
    render(
      <Text as="a" href="/docs" data-testid="link">
        docs
      </Text>,
    );
    const link = screen.getByTestId("link");
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/docs");
  });
});
