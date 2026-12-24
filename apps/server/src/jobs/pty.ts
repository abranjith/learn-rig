export interface PtyProcess {
  readonly pid: number;
  onData(listener: (data: string) => void): { dispose(): void };
  onExit(listener: (event: { exitCode: number; signal?: number }) => void): { dispose(): void };
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}

export interface PtyFactory {
  spawn(
    file: string,
    args: string[],
    options: {
      cwd: string;
      env: NodeJS.ProcessEnv;
      cols: number;
      rows: number;
    },
  ): PtyProcess;
}

/** Loads the native module only for the server, keeping file-only CLI commands independent. */
export async function createPtyFactory(): Promise<PtyFactory> {
  const { spawn } = await import("node-pty");
  return {
    spawn(file, args, options) {
      return spawn(file, args, { ...options, name: "xterm-256color" });
    },
  };
}
