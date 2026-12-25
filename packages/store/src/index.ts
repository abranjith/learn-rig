/** Package name, exported so dependants can prove the workspace link resolves. */
export const packageName = "@learn-rig/store";

export * from "./arena/repo.js";
export * from "./arena/state.js";
export * from "./catalog/refresh.js";
export * from "./catalog/sync.js";
export { flagReasonSchema } from "./db/enums.js";
export * from "./db/open.js";
export * from "./db/writer.js";
export * from "./discovery/discover.js";
export * from "./discovery/register.js";
export * from "./flags/open-flags.js";
export * from "./flags/record.js";
export * from "./game/replays.js";
export {
  questsCompletedSince,
  questsForDay,
  settleGame,
  withGameSettlement,
} from "./game/settle.js";
export * from "./home/build-control.js";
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
export * from "./home/sources.js";
export * from "./index/build.js";
export * from "./index/write.js";
export * from "./jobs/build-log.js";
export * from "./jobs/builds.js";
export * from "./jobs/import.js";
export * from "./jobs/liveness.js";
export * from "./jobs/repo.js";
export * from "./ledger/append.js";
export * from "./ledger/events.js";
export * from "./ledger/local-day.js";
export * from "./practice/answer.js";
export * from "./practice/draw.js";
export * from "./practice/layer-read.js";
export * from "./practice/layer-state.js";
export * from "./practice/reset.js";
export * from "./progress/aliases.js";
export * from "./progress/level.js";
export * from "./progress/mastery.js";
export * from "./progress/rules.js";
export * from "./progress/streak.js";
export * from "./progress/suggest.js";
export * from "./progress/summary.js";
export * from "./progress/xp.js";
export * from "./review/fsrs.js";
export { estimateMinutes, interleave, planRun } from "./review/plan.js";
export * from "./review/queue.js";
export * from "./review/rebuild.js";
export * from "./review/runs.js";
export * from "./review/state.js";
export * from "./search/query.js";
export * from "./settings/repo.js";
