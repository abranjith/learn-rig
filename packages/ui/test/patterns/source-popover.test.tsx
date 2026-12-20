import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type NumberedSourceEntry,
  SourceList,
  SourcePopover,
  supportsAnchoredPopover,
} from "../../src/index.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const web: NumberedSourceEntry = {
  number: 2,
  entry: {
    id: "guide",
    kind: "web",
    title: "How it works",
    href: "https://example.org/guide",
    location: "Basics",
    fetchedAt: "2026-12-10T12:00:00Z",
  },
};
const local: NumberedSourceEntry = {
  number: 4,
  entry: { id: "notes", kind: "local", title: "notes.md", fetchedAt: "2026-12-11T12:00:00Z" },
};

describe("SourcePopover (fallback)", () => {
  it("names the single source on its trigger", () => {
    render(<SourcePopover stepNumber={1} sources={[web]} />);
    expect(screen.getByRole("button", { name: "Source 2: How it works" })).toBeTruthy();
  });

  it("names the step when it cites several sources", () => {
    render(<SourcePopover stepNumber={3} sources={[web, local]} />);
    expect(screen.getByRole("button", { name: "Sources for step 3" })).toBeTruthy();
  });

  it("renders nothing without sources", () => {
    const { container } = render(<SourcePopover stepNumber={1} sources={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("opens the card, closes on Escape and returns focus", async () => {
    const user = userEvent.setup();
    render(<SourcePopover stepNumber={3} sources={[web, local]} locale="en-US" />);
    const trigger = screen.getByRole("button", { name: "Sources for step 3" });
    await user.click(trigger);
    const card = await screen.findByRole("dialog", { name: "Sources for step 3" });
    expect(
      within(card)
        .getByRole("link", { name: /How it works/ })
        .getAttribute("href"),
    ).toBe("https://example.org/guide");
    expect(within(card).getByText("notes.md")).toBeTruthy();
    expect(within(card).getByText("Web page · Basics · Read Dec 10, 2026")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes and calls onShowAll from See all sources", async () => {
    const user = userEvent.setup();
    const onShowAll = vi.fn();
    render(<SourcePopover stepNumber={1} sources={[web]} onShowAll={onShowAll} />);
    await user.click(screen.getByRole("button", { name: /Source 2/ }));
    await user.click(await screen.findByRole("button", { name: "See all sources" }));
    expect(onShowAll).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("has no See all sources button without onShowAll", async () => {
    const user = userEvent.setup();
    render(<SourcePopover stepNumber={1} sources={[web]} />);
    await user.click(screen.getByRole("button", { name: /Source 2/ }));
    await screen.findByRole("dialog");
    expect(screen.queryByRole("button", { name: "See all sources" })).toBeNull();
  });
});

describe("SourcePopover (native)", () => {
  function stubPlatform() {
    vi.stubGlobal("CSS", { supports: (rule: string) => rule.startsWith("anchor-name") });
    const toggle = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "togglePopover", {
      value: toggle,
      configurable: true,
    });
    Object.defineProperty(HTMLElement.prototype, "hidePopover", {
      value: vi.fn(),
      configurable: true,
    });
  }
  afterEach(() => {
    delete (HTMLElement.prototype as { togglePopover?: unknown }).togglePopover;
    delete (HTMLElement.prototype as { hidePopover?: unknown }).hidePopover;
  });

  it("detects platform support", () => {
    expect(supportsAnchoredPopover()).toBe(false);
    stubPlatform();
    expect(supportsAnchoredPopover()).toBe(true);
  });

  it("points the trigger at a native auto popover anchored to it", () => {
    stubPlatform();
    const { container } = render(<SourcePopover stepNumber={1} sources={[web]} />);
    const trigger = screen.getByRole("button", { name: "Source 2: How it works" });
    const card = container.querySelector("[popover]");
    expect(card?.getAttribute("popover")).toBe("auto");
    expect(card?.getAttribute("role")).toBe("dialog");
    expect(trigger.getAttribute("popovertarget")).toBe(card?.id);
    const anchor = (card?.parentElement as HTMLElement | null)?.style.getPropertyValue(
      "--lr-anchor",
    );
    expect(anchor).toBe(`--${card?.id}`);
    expect(trigger.className).toContain("lr-source-trigger");
  });

  it("hides the native card before showing all sources", async () => {
    stubPlatform();
    const user = userEvent.setup();
    const onShowAll = vi.fn();
    render(<SourcePopover stepNumber={1} sources={[web]} onShowAll={onShowAll} />);
    await user.click(screen.getByRole("button", { name: "See all sources", hidden: true }));
    expect(HTMLElement.prototype.hidePopover).toHaveBeenCalled();
    expect(onShowAll).toHaveBeenCalled();
  });

  it("uses the fallback when forced", () => {
    stubPlatform();
    const { container } = render(<SourcePopover stepNumber={1} sources={[web]} forceFallback />);
    expect(container.querySelector("[popover]")).toBeNull();
  });
});

describe("SourceList", () => {
  it("never links a non-https source and wraps long titles", () => {
    render(
      <SourceList
        sources={[
          { number: 1, entry: { ...web.entry, id: "js", href: "javascript:alert(1)" } },
          { number: 2, entry: { ...web.entry, id: "http", href: "http://example.org" } },
        ]}
      />,
    );
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    for (const title of screen.getAllByText("How it works"))
      expect(title.className).toContain("wrap-anywhere");
  });

  it("numbers entries and skips an unreadable date", () => {
    const { container } = render(
      <SourceList sources={[{ number: 7, entry: { ...local.entry, fetchedAt: "not a date" } }]} />,
    );
    expect(container.querySelector("li")?.textContent).toBe("7notes.mdYour files");
  });
});
