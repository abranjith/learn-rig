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
  process.stderr.write("rig: stopping… (press Ctrl+C again to quit now)\n");
  controller.abort();
};
process.on("SIGINT", onSignal);
process.on("SIGTERM", onSignal);

process.exitCode = await run(
  process.argv.slice(2),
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
