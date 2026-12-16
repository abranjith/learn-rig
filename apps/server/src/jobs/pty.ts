import { ENCODED_REVISE_ARGV } from "./argv.js";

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
      const note = args.at(-2);
      const id = args.at(-1);
      if (
        process.platform === "win32" &&
        options.env.LEARN_RIG_SHELL_JOB === "1" &&
        args.at(-3) === "--" &&
        note !== undefined &&
        id?.startsWith("--job-id=")
      ) {
        // ConPTY's argument handling can split a note surrounded by literal quotes.
        const encoded = Buffer.from(note).toString("base64url");
        return spawn(file, [...args.slice(0, -2), encoded, id], {
          ...options,
          name: "xterm-256color",
          env: { ...options.env, LEARN_RIG_SHELL_JOB: ENCODED_REVISE_ARGV },
        });
      }
      return spawn(file, args, { ...options, name: "xterm-256color" });
    },
  };
}
