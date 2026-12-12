import { CONTRACT_VERSION } from "@learn-rig/contract";
import type { Command } from "commander";
import { describe, expect, it } from "vitest";
import {
  type CliIo,
  EXIT_CODES,
  OpFailedError,
  PreconditionError,
  readCliVersion,
  run,
  UsageError,
  versionText,
} from "../src/main.js";

interface CapturedIo extends CliIo {
  readonly out: () => string;
  readonly err: () => string;
}

function captureIo(env: Record<string, string> = {}): CapturedIo {
  let out = "";
  let err = "";
  return {
    stdout: { write: (chunk: string) => (out += chunk) },
    stderr: { write: (chunk: string) => (err += chunk) },
    env,
    cwd: process.cwd(),
    out: () => out,
    err: () => err,
  };
}

/** Registers a `boom` command that throws the given error. */
function throwing(error: unknown) {
  return (program: Command) => {
    program.command("boom").action(() => {
      throw error;
    });
  };
}

describe("rig --version", () => {
  it.each(["--version", "-v"])("%s prints the CLI and contract versions", async (flag) => {
    const io = captureIo();
    expect(await run([flag], io)).toBe(EXIT_CODES.ok);
    expect(io.out()).toBe(`rig ${readCliVersion()} (contract ${CONTRACT_VERSION})\n`);
    expect(io.err()).toBe("");
  });

  it("formats the version text", () => {
    expect(versionText("1.2.3")).toBe(`rig 1.2.3 (contract ${CONTRACT_VERSION})`);
  });

  it("reads a semantic version from the package manifest", () => {
    expect(readCliVersion()).toMatch(/^\d+\.\d+\.\d+/);
  });
});

describe("rig --help", () => {
  it.each([["--help"], ["-h"], []])("%j prints help and exits 0", async (...argv) => {
    const io = captureIo();
    expect(await run(argv, io)).toBe(EXIT_CODES.ok);
    expect(io.out()).toContain("Usage: rig");
    expect(io.err()).toBe("");
  });

  it("lists registered commands", async () => {
    const io = captureIo();
    await run(["--help"], io, [(program) => program.command("status").description("show it")]);
    expect(io.out()).toContain("status");
  });
});

describe("usage errors", () => {
  it("an unexpected argument exits 2 with commander's message on stderr", async () => {
    const io = captureIo();
    expect(await run(["nope"], io)).toBe(EXIT_CODES.usage);
    expect(io.err()).toMatch(/error/i);
    expect(io.out()).toBe("");
  });

  it("an unknown command exits 2 once commands are registered", async () => {
    const io = captureIo();
    const code = await run(["nope"], io, [(program) => program.command("status")]);
    expect(code).toBe(EXIT_CODES.usage);
    expect(io.err()).toContain("unknown command 'nope'");
  });

  it("an unknown option exits 2", async () => {
    const io = captureIo();
    expect(await run(["--frobnicate"], io)).toBe(EXIT_CODES.usage);
    expect(io.err()).toContain("--frobnicate");
  });
});

describe("error translation", () => {
  it.each([
    [new UsageError("bad flag"), EXIT_CODES.usage],
    [new OpFailedError("task failed"), EXIT_CODES.opFailed],
    [new PreconditionError("rig is locked"), EXIT_CODES.precondition],
  ])("%s maps to exit code %i with its message and no stack", async (error, code) => {
    const io = captureIo();
    expect(await run(["boom"], io, [throwing(error)])).toBe(code);
    expect(io.err()).toBe(`rig: ${error.message}\n`);
    expect(io.out()).toBe("");
  });

  it("supports async command actions", async () => {
    const io = captureIo();
    const code = await run(["boom"], io, [
      (program) =>
        program.command("boom").action(async () => {
          await Promise.resolve();
          throw new PreconditionError("not approved");
        }),
    ]);
    expect(code).toBe(EXIT_CODES.precondition);
  });

  it("prints the cause of a known error only with RIG_DEBUG=1", async () => {
    const error = new OpFailedError("git failed", { cause: new Error("index.lock exists") });
    const quiet = captureIo();
    await run(["boom"], quiet, [throwing(error)]);
    expect(quiet.err()).not.toContain("index.lock");

    const debug = captureIo({ RIG_DEBUG: "1" });
    await run(["boom"], debug, [throwing(error)]);
    expect(debug.err()).toContain("index.lock exists");
  });

  it("an unexpected error exits 1 without a stack trace by default", async () => {
    const io = captureIo();
    expect(await run(["boom"], io, [throwing(new TypeError("x is undefined"))])).toBe(
      EXIT_CODES.opFailed,
    );
    expect(io.err()).toContain("rig: internal error: x is undefined");
    expect(io.err()).toContain("RIG_DEBUG=1");
    expect(io.err()).not.toMatch(/\n\s+at /);
  });

  it("an unexpected error shows its stack with RIG_DEBUG=1", async () => {
    const io = captureIo({ RIG_DEBUG: "1" });
    await run(["boom"], io, [throwing(new Error("kaput"))]);
    expect(io.err()).toMatch(/\n\s+at /);
  });

  it("handles thrown non-Error values", async () => {
    const io = captureIo();
    expect(await run(["boom"], io, [throwing("plain string")])).toBe(EXIT_CODES.opFailed);
    expect(io.err()).toContain("rig: internal error: plain string");
  });

  it("errors carry their class name and exit code", () => {
    const error = new PreconditionError("locked", { cause: "pid 42" });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("PreconditionError");
    expect(error.exitCode).toBe(3);
    expect(error.cause).toBe("pid 42");
  });
});
