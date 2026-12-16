/** Package name, exported so dependants can prove the workspace link resolves. */
export const packageName = "@learn-rig/store";

export * from "./catalog/refresh.js";
export * from "./catalog/sync.js";
export { flagReasonSchema } from "./db/enums.js";
export * from "./db/open.js";
export * from "./db/writer.js";
export * from "./discovery/discover.js";
export * from "./discovery/register.js";
export * from "./flags/open-flags.js";
export * from "./flags/record.js";
export {
  CONFIG_VERSION,
  type Config,
  ConfigError,
  configSchema,
  configSchemaFor,
  defaultConfig,
  type EnsureHomeOptions,
  ensureHome,
  GIT_INIT_SETTINGS,
  type GitInitSetting,
  gitInitSettingSchema,
  type HomeContext,
  parseConfig,
  readConfig,
  serializeConfig,
  updateConfig,
} from "./home/config.js";
export {
  type HomeEnv,
  HomeError,
  type HomeErrorKind,
  type HomeLayout,
  homeLayout,
  type LibraryInputs,
  type Resolved,
  resolveHome,
  resolveLibrary,
  type ValueSource,
} from "./home/paths.js";
export {
  applySetting,
  getSetting,
  gitInitSetting,
  isSettingKey,
  SETTING_KEYS,
  type SettingContext,
  type SettingKey,
  setSetting,
} from "./home/settings.js";
export * from "./index/build.js";
export * from "./index/write.js";
export * from "./jobs/import.js";
export * from "./jobs/liveness.js";
export * from "./jobs/repo.js";
export * from "./ledger/append.js";
export * from "./ledger/local-day.js";
export * from "./search/query.js";
export * from "./settings/repo.js";
