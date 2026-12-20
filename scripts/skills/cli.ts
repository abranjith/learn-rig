import { parseArgs } from "node:util";
import { applySync } from "./sync.ts";
import { UsageError, updateVendoredSkill } from "./update.ts";

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "sync") {
    const { values } = parseArgs({
      args,
      options: { quiet: { type: "boolean" }, check: { type: "boolean" } },
    });
    await applySync(values);
  } else {
    if (command !== "update") throw new UsageError("Expected update");
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { source: { type: "string" }, repository: { type: "string" } },
    });
    const [name, commit] = positionals;
    if (!name || !commit || positionals.length !== 2)
      throw new UsageError(
        "Usage: pnpm skills:update <name> <commit> [--source <path>] [--repository <url>]",
      );
    console.log(await updateVendoredSkill({ name, commit, ...values }));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode =
    error instanceof UsageError ||
    String((error as NodeJS.ErrnoException).code).startsWith("ERR_PARSE_ARGS")
      ? 2
      : 1;
}
