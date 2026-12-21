import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONTRAST_PAIRS,
  FilterChips,
  ModalDialog,
  SearchField,
  SearchRow,
  supportsModalDialog,
  Toast,
} from "../src/index.ts";

afterEach(cleanup);

/** jsdom has no showModal: stub it so `open` follows the calls and `close` fires an event. */
function stubDialog() {
  const proto = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
  const showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  const close = vi.fn(function (this: HTMLDialogElement) {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  });
  Object.defineProperty(proto, "showModal", { value: showModal, configurable: true });
  Object.defineProperty(proto, "close", { value: close, configurable: true });
  if (!Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "open")) {
    Object.defineProperty(proto, "open", {
      configurable: true,
      get(this: HTMLDialogElement) {
        return this.hasAttribute("open");
      },
    });
  }
  return {
    showModal,
    close,
    restore() {
      delete proto.showModal;
      delete proto.close;
    },
  };
}

function Harness({ onChange }: { onChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <ModalDialog
        open={open}
        onOpenChange={(next) => {
          onChange?.(next);
          setOpen(next);
        }}
        label="Search everything"
      >
        <button type="button">Inside</button>
      </ModalDialog>
    </>
  );
}

describe("ModalDialog (native)", () => {
  let stub: ReturnType<typeof stubDialog>;
  beforeEach(() => {
    stub = stubDialog();
  });
  afterEach(() => stub.restore());

  it("detects native support", () => {
    expect(supportsModalDialog()).toBe(true);
  });

  it("opens with showModal, names the dialog and closes on Escape (cancel)", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const trigger = screen.getByRole("button", { name: "Open" });
    trigger.focus();
    await userEvent.click(trigger);
    expect(stub.showModal).toHaveBeenCalledTimes(1);
    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    expect(dialog.getAttribute("aria-label")).toBe("Search everything");
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(dialog.getAttribute("closedby")).toBe("any");
    const cancel = new Event("cancel", { cancelable: true });
    act(() => {
      dialog.dispatchEvent(cancel);
    });
    expect(cancel.defaultPrevented).toBe(true);
    expect(onChange).toHaveBeenCalledWith(false);
    expect(stub.close).toHaveBeenCalled();
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it("closes on a backdrop click but not on a click inside", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    fireEvent.click(screen.getByRole("button", { name: "Inside", hidden: true }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerDown(dialog);
    fireEvent.click(dialog);
    expect(onChange).toHaveBeenCalledWith(false);
    expect(dialog.hasAttribute("open")).toBe(false);
  });

  it("stays open when a press inside ends on the backdrop, as when selecting text", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    // The browser sends the click to the dialog, the nearest common ancestor.
    fireEvent.pointerDown(screen.getByRole("button", { name: "Inside", hidden: true }));
    fireEvent.click(dialog);
    expect(onChange).not.toHaveBeenCalled();
    expect(dialog.hasAttribute("open")).toBe(true);
    // A click without a press (from a script) does not count as a backdrop press either.
    fireEvent.click(dialog);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not show again while already open, and closes when `open` turns false", () => {
    const { rerender } = render(
      <ModalDialog open onOpenChange={() => {}} label="Dialog">
        x
      </ModalDialog>,
    );
    rerender(
      <ModalDialog open onOpenChange={() => {}} label="Dialog">
        y
      </ModalDialog>,
    );
    expect(stub.showModal).toHaveBeenCalledTimes(1);
    rerender(
      <ModalDialog open={false} onOpenChange={() => {}} label="Dialog">
        y
      </ModalDialog>,
    );
    expect(stub.close).toHaveBeenCalledTimes(1);
  });

  it("skips focus return when the trigger has left the page", () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    render(
      <ModalDialog open onOpenChange={() => {}} label="Dialog">
        <button type="button">Inside</button>
      </ModalDialog>,
    );
    outside.remove();
    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    const focus = vi.spyOn(outside, "focus");
    act(() => {
      dialog.dispatchEvent(new Event("close"));
    });
    expect(focus).not.toHaveBeenCalled();
  });
});

describe("ModalDialog (fallback)", () => {
  it("renders the Radix dialog when showModal is missing", async () => {
    expect(supportsModalDialog()).toBe(false);
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    const dialog = await screen.findByRole("dialog", { name: "Search everything" });
    expect(dialog.tagName).toBe("DIV");
    await userEvent.keyboard("{Escape}");
    expect(onChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("SearchField", () => {
  it("is a button named by its visible text, with the shortcut hidden from the name", async () => {
    const onOpen = vi.fn();
    render(<SearchField label="Search lessons" shortcut="Ctrl K" onOpen={onOpen} />);
    const button = screen.getByRole("button", { name: "Search lessons" });
    expect(button.querySelector("kbd")?.getAttribute("aria-hidden")).toBe("true");
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    await userEvent.click(button);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("omits the shortcut when none is given", () => {
    render(<SearchField label="Find" onOpen={() => {}} />);
    expect(screen.getByRole("button", { name: "Find" }).querySelector("kbd")).toBeNull();
  });
});

describe("FilterChips", () => {
  const options = [
    { value: "all", label: "All" },
    { value: "words", label: "Words" },
  ] as const;

  it("renders one checked radio in a named group and reports changes", async () => {
    const onValueChange = vi.fn();
    render(
      <FilterChips
        legend="Show"
        name="type"
        options={options}
        value="all"
        onValueChange={onValueChange}
      />,
    );
    const group = screen.getByRole("group", { name: "Show" });
    expect(group.tagName).toBe("FIELDSET");
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(radios.filter((radio) => (radio as HTMLInputElement).checked)).toHaveLength(1);
    expect((screen.getByRole("radio", { name: "All" }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByText("Words"));
    expect(onValueChange).toHaveBeenCalledWith("words");
  });

  it("shares one name so the browser groups the radios", () => {
    render(
      <FilterChips
        legend="Show"
        name="kind"
        options={options}
        value="words"
        onValueChange={() => {}}
      />,
    );
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio.getAttribute("name")).toBe("kind");
    }
  });
});

describe("SearchRow", () => {
  it("renders highlights as marks and hides the tile from assistive technology", () => {
    const { container } = render(
      <SearchRow
        tile={{ text: "Go", tone: "mint" }}
        title={{ text: "Switch to Graphite", highlights: [[10, 14]] }}
        detail={{ text: "Use the dark theme", highlights: [[8, 12]] }}
        where="Action"
      />,
    );
    expect([...container.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual([
      "Grap",
      "dark",
    ]);
    const tile = screen.getByText("Go");
    expect(tile.getAttribute("aria-hidden")).toBe("true");
    expect(tile.className).toContain("bg-hl-mint-soft");
    expect(screen.getByText("Action")).toBeTruthy();
  });

  it("marks the active row and omits an empty detail and where", () => {
    const { container } = render(
      <SearchRow
        active
        tile={{ text: "Aa", tone: "lilac" }}
        title={{ text: "Chapter", highlights: [] }}
      />,
    );
    const row = container.querySelector("[data-slot=search-row]") as HTMLElement;
    expect(row.dataset.active).toBe("true");
    expect(row.textContent).toBe("AaChapter");
  });
});

describe("Toast", () => {
  afterEach(() => vi.useRealTimers());

  const toast = (element: Element) => element.closest<HTMLElement>("[data-slot=toast]");

  it("announces the message and its keyboard hint in a live region that was empty first", () => {
    vi.useFakeTimers();
    render(
      <Toast
        open
        onOpenChange={() => {}}
        duration={5000}
        message="Game elements off"
        actionHint="Press F8 to undo."
        action={{ label: "Undo", onClick: () => {} }}
      />,
    );
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    act(() => vi.advanceTimersByTime(100));
    expect(status.textContent).toBe("Game elements off Press F8 to undo.");
  });

  it("announces only the message when there is no action", () => {
    vi.useFakeTimers();
    render(
      <Toast
        open
        onOpenChange={() => {}}
        duration={5000}
        message="Saved"
        actionHint="Press F8 to undo."
      />,
    );
    act(() => vi.advanceTimersByTime(100));
    expect(screen.getByRole("status").textContent).toBe("Saved");
  });

  it("runs its action and closes", async () => {
    const onClick = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <Toast
        open
        onOpenChange={onOpenChange}
        duration={5000}
        message="Game elements off"
        action={{ label: "Undo", onClick }}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("closes itself after the duration", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Toast open onOpenChange={onOpenChange} duration={4000} message="Saved" />);
    act(() => vi.advanceTimersByTime(3999));
    expect(onOpenChange).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("pauses its timer while hovered or focused and restarts it after", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(
      <Toast
        open
        onOpenChange={onOpenChange}
        duration={4000}
        message="Saved"
        action={{ label: "Undo", onClick: () => {} }}
      />,
    );
    const button = screen.getByRole("button", { name: "Undo" });
    const box = toast(button) as HTMLElement;
    fireEvent.pointerEnter(box);
    act(() => vi.advanceTimersByTime(10_000));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(box.dataset.paused).toBe("true");
    fireEvent.pointerLeave(box);
    act(() => button.focus());
    act(() => vi.advanceTimersByTime(10_000));
    expect(onOpenChange).not.toHaveBeenCalled();
    act(() => button.blur());
    act(() => vi.advanceTimersByTime(3999));
    expect(onOpenChange).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("moves focus to the action on F8 and returns it on Escape", () => {
    const onOpenChange = vi.fn();
    render(
      <>
        <button type="button">Search</button>
        <Toast
          open
          onOpenChange={onOpenChange}
          duration={4000}
          message="Game elements off"
          action={{ label: "Undo", onClick: () => {} }}
        />
      </>,
    );
    const search = screen.getByRole("button", { name: "Search" });
    act(() => search.focus());
    fireEvent.keyDown(document.body, { key: "F8" });
    const undo = screen.getByRole("button", { name: "Undo" });
    expect(document.activeElement).toBe(undo);
    fireEvent.keyDown(undo, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(document.activeElement).toBe(search);
  });

  it("returns focus after the action is chosen from the keyboard", () => {
    const onClick = vi.fn();
    render(
      <>
        <button type="button">Search</button>
        <Toast
          open
          onOpenChange={() => {}}
          duration={4000}
          message="Game elements off"
          action={{ label: "Undo", onClick }}
        />
      </>,
    );
    const search = screen.getByRole("button", { name: "Search" });
    act(() => search.focus());
    fireEvent.keyDown(document, { key: "F8" });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(search);
  });

  it("ignores F8 without an action or when closed", () => {
    const { rerender } = render(
      <>
        <button type="button">Search</button>
        <Toast open onOpenChange={() => {}} duration={4000} message="Saved" />
      </>,
    );
    const search = screen.getByRole("button", { name: "Search" });
    act(() => search.focus());
    fireEvent.keyDown(document, { key: "F8" });
    expect(document.activeElement).toBe(search);
    rerender(
      <>
        <button type="button">Search</button>
        <Toast
          open={false}
          onOpenChange={() => {}}
          duration={4000}
          message="Saved"
          action={{ label: "Undo", onClick: () => {} }}
        />
      </>,
    );
    fireEvent.keyDown(document, { key: "F8" });
    expect(document.activeElement).toBe(search);
  });

  it("closes on Escape from inside, then shows no toast and an empty live region", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    const { rerender, container } = render(
      <Toast
        open
        onOpenChange={onOpenChange}
        duration={4000}
        message="Saved"
        action={{ label: "Undo", onClick: () => {} }}
      />,
    );
    act(() => vi.advanceTimersByTime(100));
    fireEvent.keyDown(screen.getByRole("button", { name: "Undo" }), { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    rerender(<Toast open={false} onOpenChange={onOpenChange} duration={4000} message="Saved" />);
    expect(container.querySelector("[data-slot=toast]")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("announces the same message again when a new action replaces the old one", () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <Toast
        open
        onOpenChange={() => {}}
        duration={4000}
        message="Saved"
        action={{ label: "Undo", onClick: () => {} }}
      />,
    );
    act(() => vi.advanceTimersByTime(100));
    rerender(
      <Toast
        open
        onOpenChange={() => {}}
        duration={4000}
        message="Saved"
        action={{ label: "Undo", onClick: () => {} }}
      />,
    );
    expect(screen.getByRole("status").textContent).toBe("");
    act(() => vi.advanceTimersByTime(100));
    expect(screen.getByRole("status").textContent).toBe("Saved");
  });

  it("uses the top layer where popover is supported", () => {
    const proto = HTMLElement.prototype as Partial<HTMLElement>;
    const showPopover = vi.fn();
    const hidePopover = vi.fn();
    Object.defineProperty(proto, "showPopover", { value: showPopover, configurable: true });
    Object.defineProperty(proto, "hidePopover", { value: hidePopover, configurable: true });
    const matches = vi.spyOn(Element.prototype, "matches").mockImplementation(function (
      this: Element,
      selector: string,
    ) {
      return selector === ":popover-open" ? showPopover.mock.calls.length > 0 : false;
    });
    try {
      const { unmount } = render(
        <Toast open onOpenChange={() => {}} duration={4000} message="Saved" />,
      );
      expect(document.querySelector("[data-slot=toast]")?.getAttribute("popover")).toBe("manual");
      expect(showPopover).toHaveBeenCalledOnce();
      unmount();
    } finally {
      matches.mockRestore();
      delete proto.showPopover;
      delete proto.hidePopover;
    }
  });
});

describe("contrast pairs for the search parts", () => {
  it("covers the checked chip and the active row", () => {
    const has = (fg: string, bg: string) =>
      CONTRAST_PAIRS.some((pair) => pair.fg === fg && pair.bg === bg);
    expect(has("primary-fg", "primary")).toBe(true);
    expect(has("fg", "hl-yellow-soft")).toBe(true);
    expect(has("fg-muted", "hl-yellow-soft")).toBe(true);
    for (const tone of ["yellow", "mint", "lilac", "sky", "coral"])
      expect(has(`hl-${tone}-ink`, `hl-${tone}-soft`)).toBe(true);
  });
});
