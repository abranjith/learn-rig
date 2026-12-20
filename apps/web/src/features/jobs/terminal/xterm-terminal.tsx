import { terminalSizeSchema } from "@learn-rig/contract";
import { useThemeTokens, xtermTheme } from "@learn-rig/ui";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { type Ref, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { activityCopy } from "../../../copy/activity.js";
import type { TerminalHandle } from "./index.js";
import "@xterm/xterm/css/xterm.css";

interface XtermTerminalProps {
  ref?: Ref<TerminalHandle>;
  inputEnabled: boolean;
  onInput: (data: string) => void;
  onResize: (cols: number, rows: number) => void;
}

const { cols, rows } = terminalSizeSchema.shape;

export function XtermTerminal({ ref, ...props }: XtermTerminalProps) {
  const root = useRef<HTMLElement>(null);
  const active = useRef<Terminal | null>(null);
  const callbacks = useRef(props);
  callbacks.current = props;
  const theme = useThemeTokens();
  const tokens = useRef(theme);
  tokens.current = theme;

  useLayoutEffect(() => {
    const container = root.current;
    if (!container) return;
    const terminal = new Terminal({
      convertEol: false,
      scrollback: 5000,
      cursorBlink: false,
      disableStdin: !callbacks.current.inputEnabled,
      allowProposedApi: false,
      linkHandler: null,
      theme: xtermTheme(tokens.current),
      fontFamily: tokens.current.fonts.mono,
      fontSize: Number.parseFloat(getComputedStyle(container).fontSize) || 14,
    });
    // xterm falls back to clickable OSC 8 links when linkHandler is null.
    const links = terminal.parser.registerOscHandler(8, () => true);
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(container);
    active.current = terminal;
    const input = terminal.onData((data) => {
      if (callbacks.current.inputEnabled) callbacks.current.onInput(data);
    });
    let previous: { cols: number; rows: number } | undefined;
    function resize() {
      const dimensions = fit.proposeDimensions();
      if (!dimensions) return;
      const width = Math.min(
        cols.maxValue ?? Infinity,
        Math.max(cols.minValue ?? 0, dimensions.cols),
      );
      const height = Math.min(
        rows.maxValue ?? Infinity,
        Math.max(rows.minValue ?? 0, dimensions.rows),
      );
      if (previous?.cols === width && previous.rows === height) return;
      previous = { cols: width, rows: height };
      terminal.resize(width, height);
      callbacks.current.onResize(width, height);
    }
    resize();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(resize, 100);
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      input.dispose();
      links.dispose();
      terminal.dispose();
      active.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (active.current) {
      active.current.options.theme = xtermTheme(theme);
      active.current.options.fontFamily = theme.fonts.mono;
      active.current.options.disableStdin = !props.inputEnabled;
    }
  }, [theme, props.inputEnabled]);

  useImperativeHandle(
    ref,
    () => ({
      write: (data) => active.current?.write(data),
      reset() {
        const terminal = active.current;
        // Reset after earlier buffered writes, before the replacement snapshot.
        terminal?.write("", () => terminal.reset());
      },
      focus: () => active.current?.focus(),
    }),
    [],
  );

  return (
    <section
      ref={root}
      data-terminal=""
      aria-label={activityCopy.output}
      className="h-80 min-w-0 overflow-hidden rounded-md border border-border bg-term-bg p-2 font-mono text-sm"
    />
  );
}
