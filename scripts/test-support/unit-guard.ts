// Setup file for `pnpm test:unit` only (see `sharedTest` in vitest.shared.ts). Unit runs leave
// out the test files that run real git, so they stay fast. A test that starts git anyway
// fails here, naming the command, so the file can be tagged and the unit run stays fast.
import { subscribe } from "node:diagnostics_channel";
import { basename, extname } from "node:path";
import { afterEach } from "vitest";

/** What Node's built-in `child_process` channel publishes for each new subprocess. */
interface SpawnMessage {
  readonly process?: { readonly spawnfile?: string | null; readonly spawnargs?: string[] };
}

const gitCommands: string[] = [];

subscribe("child_process", (message) => {
  const child = (message as SpawnMessage).process;
  // The channel fires as the process object is created; the command is set right after.
  queueMicrotask(() => {
    const file = child?.spawnfile ?? "";
    if (basename(file, extname(file)).toLowerCase() === "git") {
      gitCommands.push((child?.spawnargs ?? []).join(" "));
    }
  });
});

afterEach(() => {
  if (gitCommands.length === 0) {
    return;
  }
  const first = gitCommands[0];
  const count = gitCommands.length;
  gitCommands.length = 0;
  throw new Error(
    `This test ran git ${count} time(s), starting with \`${first}\`. Unit runs leave out tests ` +
      "that run git: put a `// @module-tag git` comment at the top of this test file.",
  );
});
