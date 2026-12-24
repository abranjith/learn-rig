#!/usr/bin/env node
import { homedir } from "node:os";
import { defaultRegistrars } from "./commands/index.js";
import { run } from "./main.js";
import { createInquirerPrompter } from "./prompts.js";

// The first Ctrl+C (or SIGTERM) asks running ops to stop cleanly: committed tasks are kept and
// the rest are cancelled. A second one exits at once.
const controller = new AbortController();
const onSignal = () => {
  if (controller.signal.aborted) {
    process.exit(1);
  }
  // Clear a status line first, so the message starts on a line of its own.
  if (process.stdout.isTTY) process.stdout.write("\r\u001b[2K");
  process.stderr.write("rig: stopping… (press Ctrl+C again to quit now)\n");
  controller.abort();
};
process.on("SIGINT", onSignal);
process.on("SIGTERM", onSignal);

const args = process.argv.slice(2);
process.exitCode = await run(
  args,
  {
    stdout: process.stdout,
    stderr: process.stderr,
    env: process.env,
    cwd: process.cwd(),
    homedir: homedir(),
    signal: controller.signal,
    ...(process.stdin.isTTY === true ? { prompter: await createInquirerPrompter() } : {}),
  },
  defaultRegistrars,
);
process.off("SIGINT", onSignal);
process.off("SIGTERM", onSignal);
if (args[0] === "serve" && controller.signal.aborted) {
  // The server has already closed. ConPTY can leave pipe handles alive after child exit.
  await Promise.all(
    [process.stdout, process.stderr].map(
      (stream) => new Promise<void>((resolve) => stream.write("", () => resolve())),
    ),
  );
  process.exit(process.exitCode);
}
