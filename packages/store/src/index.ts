/** Package name, exported so dependants can prove the workspace link resolves. */
export const packageName = "@learn-rig/store";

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
