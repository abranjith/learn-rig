import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Heading, HIGHLIGHT_TONES, Highlight, Prose, Text } from "../src/index.ts";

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

  it.each([
    [{ tone: "muted" as const }, "text-fg-muted"],
    [{ size: "reading" as const }, "text-fg text-lg leading-[1.6] text-pretty"],
    [{ size: "xs" as const }, "text-fg text-[13px]"],
    [{ size: "sm" as const }, "text-fg text-sm"],
    [{ tone: "muted" as const, size: "lg" as const }, "text-fg-muted text-lg"],
  ])("variant %j → %s", (variant, expected) => {
    render(<Text {...variant}>v</Text>);
    expect(screen.getByText("v").className).toBe(expected);
  });

  it("lets a caller class override the tone", () => {
    render(<Text className="text-accent">c</Text>);
    expect(screen.getByText("c").className).toBe("text-accent");
  });
});

describe("Heading", () => {
  it.each([
    [1, "text-5xl"],
    [2, "text-3xl"],
    [3, "text-[22px]"],
    [4, "text-lg"],
  ] as const)("level %s renders h%s with its default size", (level, size) => {
    render(<Heading level={level}>Title</Heading>);
    const heading = screen.getByRole("heading", { level, name: "Title" });
    expect(heading.tagName).toBe(`H${level}`);
    expect(heading.className.split(" ")).toEqual(
      expect.arrayContaining([
        "text-fg",
        "font-display",
        "text-balance",
        level === 4 ? "font-semibold" : "font-bold",
        size,
      ]),
    );
  });

  it("overrides the size and keeps the level", () => {
    render(
      <Heading level={1} size="lg" className="mb-2">
        Small
      </Heading>,
    );
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.className).toContain("text-lg");
    expect(heading.className).not.toContain("text-3xl");
    expect(heading.className).toContain("mb-2");
  });

  it("uses only token color classes", () => {
    render(<Heading level={2}>x</Heading>);
    const classes = screen.getByRole("heading").className.split(" ");
    expect(classes.filter((name) => /^text-(?!fg\b|balance|lg|xl|2xl|3xl)/.test(name))).toEqual([]);
  });
});

describe("Prose", () => {
  it("wraps children with the prose class at the reading measure", () => {
    render(
      <Prose data-testid="prose" className="mt-4">
        <p>body</p>
      </Prose>,
    );
    const prose = screen.getByTestId("prose");
    expect(prose.className).toBe("prose max-w-measure mt-4");
    expect(prose.textContent).toBe("body");
  });

  it("lets a caller replace the max width", () => {
    render(<Prose data-testid="prose" className="max-w-none" />);
    expect(screen.getByTestId("prose").className).toBe("prose max-w-none");
  });
});

it.each([...HIGHLIGHT_TONES, undefined])("marks a word with %s", (tone) => {
  render(tone ? <Highlight tone={tone}>word</Highlight> : <Highlight>word</Highlight>);
  const mark = screen.getByRole("mark");
  expect(mark.tagName).toBe("MARK");
  expect(mark.textContent).toBe("word");
  // A line below the text; the letters keep their one colour.
  expect(mark.className).toContain(`decoration-hl-${tone ?? "yellow"}`);
  expect(mark.className).toContain("text-fg");
  expect(mark.className).not.toContain("shadow");
});
it("keeps labels in sentence case", () => {
  const root = join(import.meta.dirname, "../src");
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" }))
    if (/\.(tsx?|css)$/.test(file)) {
      expect(readFileSync(join(root, file), "utf8"), file).not.toMatch(
        /\buppercase\b|tracking-wide/,
      );
    }
});
