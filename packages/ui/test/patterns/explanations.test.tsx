import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Analogy,
  Bridge,
  Callout,
  CitationMarker,
  DEFAULT_CALLOUT_TITLES,
  type MappingRow,
  type SourceEntry,
  SourcesPanel,
  safeHttpsUrl,
} from "../../src/index.ts";

afterEach(cleanup);

const ROWS: readonly MappingRow[] = [
  { id: "r1", familiar: "Mailbox", concept: "Queue" },
  { id: "r2", familiar: "Letter", concept: "Message" },
];

describe("Callout", () => {
  it.each(["note", "tip", "warning"] as const)("renders a %s with its default title", (type) => {
    const { container } = render(<Callout type={type}>Body text</Callout>);
    const aside = container.querySelector("aside");
    expect(aside?.getAttribute("data-type")).toBe(type);
    expect(screen.getByText(DEFAULT_CALLOUT_TITLES[type])).toBeTruthy();
    expect(screen.getByText("Body text")).toBeTruthy();
    // Body text stays in fg; the intent colour is only the tint and the icon.
    expect(aside?.className).toContain("text-fg");
  });

  it("uses a custom title when given", () => {
    render(
      <Callout type="note" title="Heads up">
        x
      </Callout>,
    );
    expect(screen.getByText("Heads up")).toBeTruthy();
    expect(screen.queryByText("Note")).toBeNull();
  });
});

describe("Analogy", () => {
  it("renders the heading, a mapping table and the where-it-breaks box", () => {
    render(
      <Analogy
        familiar="a post office"
        concept="message broker"
        rows={ROWS}
        whereItBreaks="Brokers can redeliver."
      />,
    );
    const section = screen.getByRole("region", { name: /Think of it like… a post office/ });
    expect(section.getAttribute("data-pattern")).toBe("analogy");
    const table = within(section).getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "a post office" })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: "message broker" })).toBeTruthy();
    expect(within(table).getByRole("rowheader", { name: "Mailbox" })).toBeTruthy();
    expect(within(table).getByRole("cell", { name: "Queue" })).toBeTruthy();
    const breaks = section.querySelector('[data-part="where-it-breaks"]');
    expect(breaks?.textContent).toContain("Where this breaks");
    expect(breaks?.textContent).toContain("Brokers can redeliver.");
  });

  it("renders without rows, keeping the where-it-breaks box", () => {
    const { container } = render(
      <Analogy familiar="x" concept="y" whereItBreaks="limits">
        <p>Prose body</p>
      </Analogy>,
    );
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("Prose body")).toBeTruthy();
    expect(container.querySelector('[data-part="where-it-breaks"]')).not.toBeNull();
  });

  it("treats an empty rows array like no rows", () => {
    render(<Analogy familiar="x" concept="y" rows={[]} whereItBreaks="limits" />);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("uses a custom heading and labels", () => {
    render(
      <Analogy
        familiar="x"
        concept="y"
        heading="Custom heading"
        whereItBreaks="limits"
        labels={{ whereItBreaks: "Limits" }}
      />,
    );
    expect(screen.getByRole("region", { name: /Custom heading/ })).toBeTruthy();
    expect(screen.getByText("Limits")).toBeTruthy();
    expect(screen.queryByText("Where this breaks")).toBeNull();
  });

  it("lists false friends", () => {
    render(
      <Analogy
        familiar="x"
        concept="y"
        whereItBreaks="limits"
        falseFriends={[
          { term: "Topic", note: "not a subject line" },
          { term: "Partition", note: "not a wall" },
        ]}
      />,
    );
    expect(screen.getByText("False friends")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("Topic")).toBeTruthy();
  });

  it("requires whereItBreaks at the type level", () => {
    // @ts-expect-error whereItBreaks is required
    render(<Analogy familiar="x" concept="y" />);
    expect(screen.getByText("Where this breaks")).toBeTruthy();
  });
});

describe("Bridge", () => {
  it("renders a default heading from the bridge label and a sources column", () => {
    render(
      <Bridge
        bridgeLabel="spreadsheets"
        conceptLabel="databases"
        rows={[
          { id: "a", familiar: "Sheet", concept: "Table", citations: <span>[1]</span> },
          { id: "b", familiar: "Row", concept: "Record" },
        ]}
        whereItBreaks="Joins have no sheet equivalent."
      />,
    );
    const section = screen.getByRole("region", { name: /Compare with spreadsheets/ });
    expect(section.getAttribute("data-pattern")).toBe("bridge");
    expect(screen.getByRole("columnheader", { name: "Sources" })).toBeTruthy();
    expect(screen.getByText("[1]")).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(3);
  });

  it("omits the sources column when no row cites", () => {
    render(<Bridge bridgeLabel="a" conceptLabel="b" rows={ROWS} whereItBreaks="w" />);
    expect(screen.queryByRole("columnheader", { name: "Sources" })).toBeNull();
  });

  it("gives each row a report button described by its row header", async () => {
    const user = userEvent.setup();
    const onReportIssue = vi.fn();
    render(
      <Bridge
        bridgeLabel="a"
        conceptLabel="b"
        rows={ROWS}
        whereItBreaks="w"
        onReportIssue={onReportIssue}
      />,
    );
    const buttons = screen.getAllByRole("button", { name: "Report a problem" });
    expect(buttons).toHaveLength(2);
    const describedBy = buttons[1]?.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(describedBy)?.textContent).toBe("Letter");
    await user.click(buttons[1] as HTMLElement);
    expect(onReportIssue).toHaveBeenCalledWith("r2");
  });

  it("has no report buttons without a handler", () => {
    render(<Bridge bridgeLabel="a" conceptLabel="b" rows={ROWS} whereItBreaks="w" />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("requires whereItBreaks at the type level", () => {
    // @ts-expect-error whereItBreaks is required
    render(<Bridge bridgeLabel="a" conceptLabel="b" />);
    expect(screen.getByText("Compare with a")).toBeTruthy();
  });

  it("keeps ids unique when two bridges share row ids", () => {
    render(
      <>
        <Bridge
          bridgeLabel="a"
          conceptLabel="b"
          rows={ROWS}
          whereItBreaks="w"
          onReportIssue={() => undefined}
        />
        <Bridge
          bridgeLabel="c"
          conceptLabel="d"
          rows={ROWS}
          whereItBreaks="w"
          onReportIssue={() => undefined}
        />
      </>,
    );
    const ids = screen
      .getAllByRole("button", { name: "Report a problem" })
      .map((button) => button.getAttribute("aria-describedby"));
    expect(new Set(ids).size).toBe(4);
  });
});

describe("CitationMarker", () => {
  it("renders a superscript button that reports its source ids", async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();
    const { container } = render(
      <CitationMarker index={3} sourceIds={["s1", "s2"]} onActivate={onActivate} />,
    );
    expect(container.querySelector("sup")).not.toBeNull();
    const button = screen.getByRole("button", { name: "Source 3" });
    expect(button.textContent).toBe("[3]");
    await user.click(button);
    expect(onActivate).toHaveBeenCalledWith(["s1", "s2"]);
  });

  it("is keyboard operable", async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();
    render(<CitationMarker index={1} sourceIds={["s1"]} onActivate={onActivate} />);
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("does not throw without a handler", async () => {
    const user = userEvent.setup();
    render(<CitationMarker index={1} sourceIds={["s1"]} />);
    await user.click(screen.getByRole("button"));
  });

  it("renders an unsourced label instead of a button", () => {
    const { container } = render(<CitationMarker index={2} sourceIds={["s1"]} unsourced />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("unsourced")).toBeTruthy();
    expect(
      container.querySelector('[data-pattern="citation-marker"]')?.getAttribute("data-unsourced"),
    ).toBe("true");
  });

  it("treats an empty source list as unsourced", () => {
    render(<CitationMarker index={2} sourceIds={[]} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("accepts custom labels", () => {
    render(
      <CitationMarker index={4} sourceIds={["s"]} labels={{ sourcesFor: (n) => `Fuentes ${n}` }} />,
    );
    expect(screen.getByRole("button", { name: "Fuentes 4" })).toBeTruthy();
  });
});

describe("safeHttpsUrl", () => {
  it.each([
    ["https://example.com/a?b=c", "https://example.com/a?b=c"],
    ["HTTPS://EXAMPLE.COM/", "https://example.com/"],
  ])("accepts %s", (input, expected) => {
    expect(safeHttpsUrl(input)).toBe(expected);
  });

  it.each([
    undefined,
    "",
    "http://example.com",
    "javascript:alert(1)",
    "data:text/html,hi",
    "file:///etc/passwd",
    "/relative/path",
    "not a url",
  ])("rejects %s", (input) => {
    expect(safeHttpsUrl(input)).toBeUndefined();
  });
});

const SOURCES: readonly SourceEntry[] = [
  {
    id: "w1",
    title: "Official guide",
    kind: "web",
    href: "https://example.com/guide",
    fetchedAt: "2026-03-04T10:00:00Z",
  },
  {
    id: "w2",
    title: "Plain http page",
    kind: "web",
    href: "http://example.com/insecure",
    fetchedAt: "2026-03-05T10:00:00Z",
  },
  {
    id: "m1",
    title: "Reference tool entry",
    kind: "mcp",
    location: "docs/search#queues",
    fetchedAt: new Date("2026-03-06T10:00:00Z"),
  },
  {
    id: "l1",
    title: "notes.md",
    kind: "local",
    location: "./notes.md#L10",
    href: "javascript:alert(1)",
    fetchedAt: "not a date",
  },
];

describe("SourcesPanel", () => {
  it("renders nothing while closed", () => {
    render(<SourcesPanel sources={SOURCES} open={false} onOpenChange={() => undefined} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("groups sources by kind in a fixed order", () => {
    render(<SourcesPanel sources={SOURCES} open onOpenChange={() => undefined} locale="en-US" />);
    const dialog = screen.getByRole("dialog", { name: "Sources" });
    const headings = within(dialog)
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual(["Web", "Documentation tools", "Local files"]);
  });

  it("links only https sources, opening in a new tab without an opener", () => {
    render(<SourcesPanel sources={SOURCES} open onOpenChange={() => undefined} />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    const link = links[0] as HTMLAnchorElement;
    expect(link.textContent).toContain("Official guide");
    expect(link.getAttribute("href")).toBe("https://example.com/guide");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    // Non-https addresses are shown as plain text, never as a link.
    expect(screen.getByText("http://example.com/insecure")).toBeTruthy();
    expect(screen.getByText("javascript:alert(1)").closest("a")).toBeNull();
  });

  it("wraps long source URLs", () => {
    const href = `https://example.org/${"x".repeat(200)}`;
    render(
      <SourcesPanel
        sources={[{ id: "long", kind: "web", title: href, href, fetchedAt: new Date() }]}
        open
        onOpenChange={() => {}}
      />,
    );
    expect(screen.getByRole("link", { name: href }).className).toContain("wrap-anywhere");
  });
  it("marks highlighted sources as cited here", () => {
    render(
      <SourcesPanel sources={SOURCES} highlighted={["m1"]} open onOpenChange={() => undefined} />,
    );
    const cited = document.querySelectorAll('[data-cited="true"]');
    expect(cited).toHaveLength(1);
    expect(cited[0]?.getAttribute("data-source")).toBe("m1");
    expect(within(cited[0] as HTMLElement).getByText("cited here")).toBeTruthy();
    expect(screen.getAllByText("cited here")).toHaveLength(1);
  });

  it("formats fetch dates with the given locale and skips invalid dates", () => {
    render(<SourcesPanel sources={SOURCES} open onOpenChange={() => undefined} locale="en-US" />);
    expect(screen.getByText("Read Mar 4, 2026")).toBeTruthy();
    const local = document.querySelector('[data-source="l1"]');
    expect(local?.textContent).not.toContain("Read ");
    expect(local?.textContent).toContain("./notes.md#L10");
  });

  it("shows an empty state", () => {
    render(<SourcesPanel sources={[]} open onOpenChange={() => undefined} />);
    expect(screen.getByText("No sources recorded for this lesson")).toBeTruthy();
  });

  it("closes via the close button and Escape", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<SourcesPanel sources={SOURCES} open onOpenChange={onOpenChange} />);
    await user.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
    onOpenChange.mockClear();
    await user.click(screen.getByRole("button", { name: /close/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("merges partial kind labels with the defaults", () => {
    render(
      <SourcesPanel
        sources={SOURCES}
        open
        onOpenChange={() => undefined}
        labels={{ title: "Quellen", kinds: { web: "Netz" } }}
      />,
    );
    expect(screen.getByRole("dialog", { name: "Quellen" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Netz" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Local files" })).toBeTruthy();
  });
});
