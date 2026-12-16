import { startServer } from "@learn-rig/server";
import open from "open";
import { UsageError } from "../errors.js";
import { homeFor } from "../home.js";
import type { CommandRegistrar } from "../main.js";
import { resolveRigCommand, resolveWebDist } from "../serve-paths.js";

interface Options {
  port: string;
  open: boolean;
  json?: boolean;
}

async function untilAborted(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return;
  await new Promise<void>((resolve) =>
    signal.addEventListener("abort", () => resolve(), { once: true }),
  );
}

export const registerServe: CommandRegistrar = (program, io) => {
  program
    .command("serve")
    .description("serve the learn-rig shell on this computer")
    .option("--port <n>", "port to listen on; use 0 for a free port", "7317")
    .option("--no-open", "print the URL without opening the browser")
    .option("--json", "print the URL and port as JSON")
    .action(async (options: Options) => {
      const port = Number(options.port);
      if (!/^\d+$/.test(options.port) || !Number.isInteger(port) || port > 65535) {
        throw new UsageError("--port must be a whole number from 0 to 65535");
      }
      const staticDir = await resolveWebDist(io);
      const home = await homeFor(io);
      const server = await startServer({
        home,
        staticDir,
        port,
        rigCommand: resolveRigCommand(),
        env: io.env,
        ...(io.services?.pty ? { pty: io.services.pty } : {}),
      });
      try {
        io.stdout.write(
          options.json
            ? `${JSON.stringify({ url: server.url, port: server.port })}\n`
            : `learn-rig is running at ${server.url}\nPress Ctrl+C to stop.\n`,
        );
        if (options.open && !io.signal.aborted) {
          const opener = io.services?.openBrowser ?? open;
          void Promise.resolve()
            .then(() => opener(server.url))
            .catch(() => {
              io.stderr.write("warning: could not open the browser; use the URL printed above\n");
            });
        }
        await untilAborted(io.signal);
      } finally {
        await server.close();
      }
    });
};
