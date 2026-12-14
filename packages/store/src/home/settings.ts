import { mkdir } from "node:fs/promises";
import { normalizeAbsolute, type PathPlatform, toPathPlatform } from "@learn-rig/contract/node";
import { type Config, GIT_INIT_SETTINGS, type GitInitSetting, updateConfig } from "./config.js";
import { HomeError } from "./paths.js";

/** The keys `rig config get|set` accepts. */
export const SETTING_KEYS = ["library", "agent", "git-init"] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

export function isSettingKey(key: string): key is SettingKey {
  return (SETTING_KEYS as readonly string[]).includes(key);
}

function unknownKey(key: string): HomeError {
  return new HomeError(
    "usage",
    `unknown setting "${key}"; valid settings: ${SETTING_KEYS.join(", ")}`,
  );
}

/** A setting's current value as printed by `rig config get <key>`; undefined when unset. */
export function getSetting(config: Config, key: string): string | undefined {
  if (!isSettingKey(key)) {
    throw unknownKey(key);
  }
  if (key === "git-init") {
    return gitInitSetting(config);
  }
  return key === "library" ? config.library : config.settings.agent;
}

/** The `git-init` setting; `ask` when unset (FEAT-005 D3: learn-rig never assumes). */
export function gitInitSetting(config: Config): GitInitSetting {
  return config.settings["git-init"] ?? "ask";
}

export interface SettingContext {
  readonly platform: PathPlatform;
  /** Adapter ids `agent` may name (the runner's registry; the store never imports it). */
  readonly knownAgents: readonly string[];
}

/** Applies one `rig config set` to a config. Pure; throws `HomeError` (usage) on a bad value. */
export function applySetting(
  config: Config,
  key: string,
  value: string,
  context: SettingContext,
): Config {
  if (!isSettingKey(key)) {
    throw unknownKey(key);
  }
  if (key === "library") {
    if (value === "") {
      const { library: _cleared, ...rest } = config;
      return rest;
    }
    const path = normalizeAbsolute(context.platform, value);
    if (path === undefined) {
      throw new HomeError(
        "usage",
        `library must be an absolute path (\`~\` is not expanded); got "${value}"`,
      );
    }
    return { ...config, library: path };
  }
  if (key === "git-init") {
    if (value === "") {
      const { "git-init": _cleared, ...settings } = config.settings;
      return { ...config, settings };
    }
    if (!(GIT_INIT_SETTINGS as readonly string[]).includes(value)) {
      throw new HomeError(
        "usage",
        `git-init must be one of: ${GIT_INIT_SETTINGS.join(", ")}; got "${value}"`,
      );
    }
    return { ...config, settings: { ...config.settings, "git-init": value as GitInitSetting } };
  }
  if (value === "") {
    const { agent: _cleared, ...settings } = config.settings;
    return { ...config, settings };
  }
  if (!context.knownAgents.includes(value)) {
    throw new HomeError(
      "usage",
      `unknown agent "${value}"; known agents: ${context.knownAgents.join(", ")}`,
    );
  }
  return { ...config, settings: { ...config.settings, agent: value } };
}

/** `rig config set`: saves the setting (under the config lock) and creates a new library folder. */
export async function setSetting(
  home: string,
  key: string,
  value: string,
  context: Partial<SettingContext> & Pick<SettingContext, "knownAgents">,
): Promise<Config> {
  const full: SettingContext = {
    platform: context.platform ?? toPathPlatform(process.platform),
    knownAgents: context.knownAgents,
  };
  // Validate before taking the lock, so a bad value never touches the file.
  applySetting({ version: 1, roots: [], rigs: [], sources: {}, settings: {} }, key, value, full);
  const saved = await updateConfig(
    home,
    (config) => applySetting(config, key, value, full),
    full.platform,
  );
  if (key === "library" && saved.library !== undefined) {
    await mkdir(saved.library, { recursive: true });
  }
  return saved;
}
