import { redactRegistry } from "@learn-rig/contract/node";
import { KNOWN_AGENT_ADAPTERS } from "@learn-rig/runner";
import { getSetting, readConfig, SETTING_KEYS, setSetting } from "@learn-rig/store";
import type { Command } from "commander";
import { homeFor } from "../home.js";
import type { CliIo } from "../main.js";

interface JsonOption {
  readonly json?: boolean;
}

const FROM_LABEL = {
  flag: "--in",
  env: "environment",
  setting: "setting",
  default: "default",
} as const;

/** Registers `rig config get|set|path`. */
export function registerConfig(program: Command, io: CliIo): void {
  const config = program
    .command("config")
    .description("show or change learn-rig settings (stored in <home>/config.json)");

  config
    .command("get")
    .description(`print the config, or one setting (${SETTING_KEYS.join(", ")})`)
    .argument("[key]", "setting to print")
    .option("--json", "print JSON")
    .action(async (key: string | undefined, options: JsonOption) => {
      const { home } = await homeFor(io);
      const current = await readConfig(home.path);
      if (key === undefined) {
        const safe = { ...current, sources: redactRegistry(current.sources) };
        io.stdout.write(`${JSON.stringify(safe, null, 2)}\n`);
        return;
      }
      const value = getSetting(current, key);
      io.stdout.write(
        options.json === true
          ? `${JSON.stringify({ key, value: value ?? null })}\n`
          : value === undefined
            ? ""
            : `${value}\n`,
      );
    });

  config
    .command("set")
    .description(`change a setting (${SETTING_KEYS.join(", ")}); an empty value clears it`)
    .argument("<key>", "setting to change")
    .argument("<value>", "new value")
    .action(async (key: string, value: string) => {
      const { home } = await homeFor(io);
      const saved = await setSetting(home.path, key, value, { knownAgents: KNOWN_AGENT_ADAPTERS });
      const now = getSetting(saved, key);
      io.stdout.write(now === undefined ? `${key} cleared\n` : `${key} = ${now}\n`);
    });

  config
    .command("path")
    .description("print the learn-rig home, config file and rig library, and where each comes from")
    .option("--json", "print JSON")
    .action(async (options: JsonOption) => {
      const ctx = await homeFor(io);
      if (options.json === true) {
        io.stdout.write(
          `${JSON.stringify(
            { home: ctx.home, config: ctx.layout.config, library: ctx.library },
            null,
            2,
          )}\n`,
        );
        return;
      }
      const homeFrom = ctx.home.from === "env" ? "LEARN_RIG_HOME" : "default";
      const libraryFrom =
        ctx.library.from === "env" ? "LEARN_RIG_LIBRARY" : FROM_LABEL[ctx.library.from];
      io.stdout.write(
        [
          `home     ${ctx.home.path}  (${homeFrom})`,
          `config   ${ctx.layout.config}`,
          `library  ${ctx.library.path}  (${libraryFrom})`,
          "",
        ].join("\n"),
      );
    });
}
