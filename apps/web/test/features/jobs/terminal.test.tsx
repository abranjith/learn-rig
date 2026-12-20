import { ThemeProvider } from "@learn-rig/ui";
import { act, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { expect, it, vi } from "vitest";
import type { TerminalHandle } from "../../../src/features/jobs/terminal/index.js";
import { XtermTerminal } from "../../../src/features/jobs/terminal/xterm-terminal.js";

const fake = vi.hoisted(() => ({
  write: vi.fn((_data: string, callback?: () => void) => callback?.()),
  reset: vi.fn(),
  resize: vi.fn(),
  focus: vi.fn(),
  dispose: vi.fn(),
  options: { disableStdin: false, theme: { background: "" }, fontFamily: "" },
  osc: vi.fn(() => ({ dispose: vi.fn() })),
  input: (_data: string) => {},
  dimensions: { cols: 999, rows: 1 },
  observe: () => {},
}));

vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    options = fake.options;
    parser = { registerOscHandler: fake.osc };
    write = fake.write;
    reset = fake.reset;
    resize = fake.resize;
    focus = fake.focus;
    dispose = fake.dispose;
    loadAddon() {}
    open() {}
    onData(callback: (data: string) => void) {
      fake.input = callback;
      return { dispose: vi.fn() };
    }
  },
}));
vi.mock("@xterm/addon-fit", () => ({
  FitAddon: class {
    proposeDimensions() {
      return fake.dimensions;
    }
  },
}));

it("writes and resets, gates input, applies theme changes and clamps debounced sizes", () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        fake.observe = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const ref = createRef<TerminalHandle>();
  const onInput = vi.fn();
  const onResize = vi.fn();
  const view = (theme: "light" | "dark", inputEnabled: boolean) => (
    <ThemeProvider theme={theme} calm={theme === "dark"}>
      <XtermTerminal {...{ ref, onInput, onResize, inputEnabled }} />
    </ThemeProvider>
  );
  const { rerender, unmount } = render(view("light", true));
  expect(screen.getByRole("region", { name: "Output from the command line" })).toBeTruthy();
  expect(fake.osc).toHaveBeenCalledWith(8, expect.any(Function));
  expect(onResize).toHaveBeenLastCalledWith(500, 5);
  const light = fake.options.theme.background;
  ref.current?.write("text");
  ref.current?.reset();
  ref.current?.focus();
  expect(fake.write).toHaveBeenCalledWith("text");
  expect(fake.reset).toHaveBeenCalledOnce();
  expect(fake.focus).toHaveBeenCalledOnce();
  fake.input("\x03");
  expect(onInput).toHaveBeenCalledWith("\x03");

  rerender(view("dark", false));
  expect(fake.options.disableStdin).toBe(true);
  expect(fake.options.theme.background).not.toBe(light);
  fake.input("ignored");
  expect(onInput).toHaveBeenCalledTimes(1);
  fake.dimensions = { cols: 1, rows: 400 };
  fake.observe();
  act(() => vi.advanceTimersByTime(99));
  expect(onResize).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(1));
  expect(onResize).toHaveBeenLastCalledWith(20, 200);
  unmount();
  expect(fake.dispose).toHaveBeenCalledOnce();
  vi.useRealTimers();
});
