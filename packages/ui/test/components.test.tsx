import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ChoiceCard,
  CONTRAST_PAIRS,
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
  HIGHLIGHT_TONES,
  IconButton,
  Input,
  Label,
  Progress,
  RadioGroup,
  RadioGroupItem,
  SegmentedControl,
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
    expect(button.className).toContain(
      {
        primary: "bg-primary",
        secondary: "bg-surface-sunken",
        ghost: "hover:bg-surface-sunken",
        outline: "border-border-strong",
        danger: "bg-danger",
        link: "text-accent",
      }[variant],
    );
    expect(button.className).not.toMatch(/\b(bg|text)-(destructive|background)\b/);
  });

  it.each(sizes)("renders the %s size", (size) => {
    render(<Button size={size} aria-label="x" />);
    expect(screen.getByRole("button").dataset.size).toBe(size);
    expect(screen.getByRole("button").className).toContain(
      { sm: "h-9", md: "h-11", lg: "h-12", icon: "size-11", "icon-sm": "size-9" }[size],
    );
  });

  it("defaults to primary and md, with a visible focus ring", () => {
    render(<Button>Go</Button>);
    const button = screen.getByRole("button");
    expect(button.dataset.variant).toBe("primary");
    expect(button.dataset.size).toBe("md");
    expect(button.className).toContain("bg-primary text-primary-fg");
    expect(button.className).not.toContain("bg-accent");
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
    expect(ref.current?.className).not.toContain("bg-primary ");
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
  it.each([
    "neutral",
    "accent",
    "success",
    "warning",
    "danger",
    "info",
    ...HIGHLIGHT_TONES,
  ] as const)("pairs the %s fill with its text token", (tone) => {
    render(<Badge tone={tone}>Label</Badge>);
    const badge = screen.getByText("Label");
    expect(badge.dataset.tone).toBe(tone);
    expect(
      CONTRAST_PAIRS.some(
        ({ fg, bg, min }) =>
          min === 4.5 &&
          badge.classList.contains(`bg-${bg}`) &&
          badge.classList.contains(`text-${fg}`),
      ),
    ).toBe(true);
  });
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
    expect(
      screen.getByRole("radio", { name: "B" }).querySelector("[data-slot=radio-group-indicator]")
        ?.className,
    ).toContain("size-2.5");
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
    expect(checkbox.querySelector("svg")).toBeNull();
    await user.tab();
    await user.keyboard(" ");
    expect(checkbox.querySelector("svg")).toBeTruthy();
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
    const toggle = screen.getByRole("switch", { name: "calm" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(toggle.className).toContain("border-border-strong");
    expect(toggle.className).not.toContain("bg-surface-sunken");
    await user.tab();
    await user.keyboard(" ");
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
    await user.tab();
    await user.keyboard("{ArrowRight}");
    await screen.findByText("Second");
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

it("separates cards by surface alone", () => {
  render(<Card data-testid="card" />);
  const card = screen.getByTestId("card");
  expect(card.className).toContain("rounded-card bg-surface");
  expect(card.className).not.toMatch(/border|shadow/);
});

it("selects from the entire label", async () => {
  render(<ChoiceCard control={<Checkbox />}>Option</ChoiceCard>);
  const box = screen.getByRole("checkbox", { name: "Option" });
  const label = box.closest("label");
  expect(label?.className).toContain("has-[[data-state=checked]]:bg-hl-yellow-soft");
  if (label) await userEvent.click(label);
  expect(box.dataset.state).toBe("checked");
});
it.each(["correct", "incorrect", "answer"] as const)("shows the %s result", (state) => {
  render(
    <ChoiceCard state={state} control={<Checkbox />}>
      Choice
    </ChoiceCard>,
  );
  expect(
    screen.getByText(state === "incorrect" ? "Your answer" : "Correct answer").querySelector("svg")
      ?.dataset.icon,
  ).toBe(state === "incorrect" ? "danger" : "success");
});

it("keeps one segment selected and explains disabled options", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(
    <SegmentedControl
      label="View"
      value="one"
      onValueChange={change}
      options={[
        { value: "one", label: "First" },
        { value: "two", label: "Second" },
        { value: "three", label: "Third", disabled: true, hint: "Unavailable" },
      ]}
    />,
  );
  expect(screen.getByRole("radiogroup", { name: "View" })).toBeTruthy();
  const first = screen.getByRole("radio", { name: "First" });
  expect(first.dataset.state).toBe("on");
  await user.click(first);
  expect(change).not.toHaveBeenCalled();
  await user.keyboard("{ArrowRight}");
  await vi.waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Second" })),
  );
  await user.keyboard(" ");
  expect(change).toHaveBeenCalledWith("two");
  expect(screen.getByRole("radio", { name: "Third" })).toHaveProperty("disabled", true);
  await user.tab();
  expect((await screen.findByRole("tooltip")).textContent).toBe("Unavailable");
  expect(change).toHaveBeenCalledTimes(1);
});

it("names the icon button and shows its tooltip on focus", async () => {
  const user = userEvent.setup();
  render(<IconButton label="Search" icon="search" />);
  const button = screen.getByRole("button", { name: "Search" });
  expect(button.querySelector("[data-icon=search]")).toBeTruthy();
  expect(button.dataset.variant).toBe("ghost");
  expect(button.dataset.size).toBe("icon");
  await user.tab();
  expect((await screen.findByRole("tooltip")).textContent).toBe("Search");
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("tooltip")).toBeNull();
});
it("keeps the name without a tooltip", async () => {
  render(<IconButton icon="close" label="Close" tooltip={false} variant="outline" size="sm" />);
  const button = screen.getByRole("button", { name: "Close" });
  await userEvent.tab();
  expect(button.dataset.variant).toBe("outline");
  expect(button.dataset.size).toBe("icon-sm");
  expect(screen.queryByRole("tooltip")).toBeNull();
});
