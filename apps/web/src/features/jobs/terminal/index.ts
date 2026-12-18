import { lazy } from "react";

export interface TerminalHandle {
  write(data: string): void;
  reset(): void;
  focus(): void;
}

export const XtermTerminal = lazy(async () => ({
  default: (await import("./xterm-terminal.js")).XtermTerminal,
}));
