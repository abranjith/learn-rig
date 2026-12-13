import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Badge,
  Button,
  Checkbox,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
  Progress,
  RadioGroup,
  RadioGroupItem,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../src/index.ts";

afterEach(cleanup);

describe("Button", () => {
  const variants = ["primary", "secondary", "ghost", "outline", "danger", "link"] as const;
  const sizes = ["sm", "md", "lg", "icon", "icon-sm"] as const;

  it.each(variants)("renders the %s variant with token classes", (variant) => {
    render(<Button variant={variant}>Go</Button>);
    const button = screen.getByRole("button", { name: "Go" });
    expect(button.dataset.variant).toBe(variant);
    expect(button.className).not.toMatch(/\b(bg|text)-(primary|destructive|background)\b/);
  });

  it.each(sizes)("renders the %s size", (size) => {
    render(<Button size={size} aria-label="x" />);
    expect(screen.getByRole("button").dataset.size).toBe(size);
  });

  it("defaults to primary and md, with a visible focus ring", () => {
    render(<Button>Go</Button>);
    const button = screen.getByRole("button");
    expect(button.dataset.variant).toBe("primary");
    expect(button.dataset.size).toBe("md");
    expect(button.className).toContain("bg-accent");
    expect(button.className).toContain("focus-visible:ring-ring");
  });

  it("forwards a ref and lets the caller class win conflicts", () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <Button ref={ref} className="bg-danger">
        Go
      </Button>,
    );
    expect(ref.current?.tagName).toBe("BUTTON");
    expect(ref.current?.className).toContain("bg-danger");
    expect(ref.current?.className).not.toContain("bg-accent ");
  });

  it("renders its child element with asChild", () => {
    render(
      <Button asChild>
        <a href="https://example.org">Docs</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Docs" });
    expect(link.className).toContain("inline-flex");
  });

  it("does not fire clicks when disabled", async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Go
      </Button>,
    );
    await userEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("Badge", () => {
  it.each(["neutral", "accent", "success", "warning", "danger", "info"] as const)(
    "pairs the %s fill with its text token",
    (tone) => {
      render(<Badge tone={tone}>Label</Badge>);
      const badge = screen.getByText("Label");
      expect(badge.dataset.tone).toBe(tone);
      if (tone === "neutral") {
        expect(badge.className).toContain("text-fg");
      } else {
        expect(badge.className).toContain(`bg-${tone}`);
        expect(badge.className).toContain(`text-${tone}-fg`);
      }
    },
  );
});

describe("Dialog", () => {
  it("opens, moves focus inside, and closes with Escape", async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Open</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
          <DialogDescription>Body</DialogDescription>
          <Input aria-label="name" />
        </DialogContent>
      </Dialog>,
    );
    await user.click(screen.getByRole("button", { name: "Open" }));
    const dialog = screen.getByRole("dialog", { name: "Title" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(dialog.className).toContain("bg-surface-raised");
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open" }));
  });
});

describe("RadioGroup", () => {
  it("selects with the arrow keys", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <RadioGroup aria-label="choice" defaultValue="a" onValueChange={onValueChange}>
        <RadioGroupItem value="a" aria-label="A" />
        <RadioGroupItem value="b" aria-label="B" />
        <RadioGroupItem value="c" aria-label="C" />
      </RadioGroup>,
    );
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "A" }));
    // Hold the key as a person does: Radix moves focus on a timer and checks the newly
    // focused radio only while an arrow key is down.
    await user.keyboard("{ArrowDown>}");
    await vi.waitFor(() =>
      expect(screen.getByRole("radio", { name: "B" }).getAttribute("aria-checked")).toBe("true"),
    );
    await user.keyboard("{/ArrowDown}");
    expect(onValueChange).toHaveBeenLastCalledWith("b");
  });
});

describe("Checkbox and Switch", () => {
  it("toggle their checked state", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Checkbox aria-label="agree" />
        <Switch aria-label="calm" />
      </>,
    );
    const checkbox = screen.getByRole("checkbox", { name: "agree" });
    await user.click(checkbox);
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
    const toggle = screen.getByRole("switch", { name: "calm" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await user.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });
});

describe("Label and Input", () => {
  it("associate by id", () => {
    render(
      <>
        <Label htmlFor="title">Title</Label>
        <Input id="title" />
      </>,
    );
    expect(screen.getByLabelText("Title").tagName).toBe("INPUT");
  });
});

describe("Tabs", () => {
  it("switches panels", async () => {
    const user = userEvent.setup();
    render(
      <Tabs defaultValue="one">
        <TabsList>
          <TabsTrigger value="one">One</TabsTrigger>
          <TabsTrigger value="two">Two</TabsTrigger>
        </TabsList>
        <TabsContent value="one">First</TabsContent>
        <TabsContent value="two">Second</TabsContent>
      </Tabs>,
    );
    await user.click(screen.getByRole("tab", { name: "Two" }));
    expect(screen.getByRole("tabpanel").textContent).toBe("Second");
  });
});

describe("Progress", () => {
  it("exposes its value", () => {
    render(<Progress value={40} aria-label="loading" />);
    const bar = screen.getByRole("progressbar", { name: "loading" });
    expect(bar.getAttribute("aria-valuenow")).toBe("40");
  });

  it("fills relative to max and clamps overflow", () => {
    const { container, rerender } = render(<Progress value={3} max={4} aria-label="quest" />);
    const bar = screen.getByRole("progressbar", { name: "quest" });
    expect(bar.getAttribute("aria-valuemax")).toBe("4");
    const indicator = container.querySelector<HTMLElement>('[data-slot="progress-indicator"]');
    expect(indicator?.style.transform).toBe("translateX(-25%)");
    rerender(<Progress value={null} aria-label="quest" />);
    expect(indicator?.style.transform).toBe("translateX(-100%)");
  });
});

describe("Command", () => {
  it("filters items by the typed text", async () => {
    const user = userEvent.setup();
    render(
      <Command label="Search">
        <CommandInput placeholder="Search" />
        <CommandList>
          <CommandEmpty>No results</CommandEmpty>
          <CommandItem>Alpha</CommandItem>
          <CommandItem>Beta</CommandItem>
        </CommandList>
      </Command>,
    );
    await user.type(screen.getByPlaceholderText("Search"), "bet");
    expect(screen.queryByText("Alpha")).toBeNull();
    expect(screen.getByText("Beta")).toBeTruthy();
    await user.clear(screen.getByPlaceholderText("Search"));
    await user.type(screen.getByPlaceholderText("Search"), "zzz");
    expect(screen.getByText("No results")).toBeTruthy();
  });
});
