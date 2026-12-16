import type { PtyFactory, PtyProcess } from "../../src/jobs/pty.js";

export class FakeTerminal implements PtyProcess {
  readonly pid = 10;
  readonly inputs: string[] = [];
  readonly sizes: [number, number][] = [];
  killed = false;
  #out = new Set<(data: string) => void>();
  #exit = new Set<(event: { exitCode: number }) => void>();
  onData(listener: (data: string) => void) {
    this.#out.add(listener);
    return {
      dispose: () => {
        this.#out.delete(listener);
      },
    };
  }
  onExit(listener: (event: { exitCode: number }) => void) {
    this.#exit.add(listener);
    return {
      dispose: () => {
        this.#exit.delete(listener);
      },
    };
  }
  write(data: string) {
    this.inputs.push(data);
  }
  resize(cols: number, rows: number) {
    this.sizes.push([cols, rows]);
  }
  kill() {
    this.killed = true;
    this.exit(1);
  }
  output(data: string) {
    for (const listener of this.#out) listener(data);
  }
  exit(exitCode: number) {
    for (const listener of this.#exit) listener({ exitCode });
  }
}

export function fakePty() {
  const spawns: {
    file: string;
    args: string[];
    options: Parameters<PtyFactory["spawn"]>[2];
    terminal: FakeTerminal;
  }[] = [];
  const pty: PtyFactory = {
    spawn(file, args, options) {
      const terminal = new FakeTerminal();
      spawns.push({ file, args, options, terminal });
      return terminal;
    },
  };
  return { pty, spawns };
}
