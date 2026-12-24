import { posix, win32 } from "node:path";
import { normalizeAbsolute, type PathPlatform } from "@learn-rig/contract/node";

/**
 * Where learn-rig keeps its files (plan §4 "Storage Strategy"). Pure: the environment, the OS
 * home folder and the platform are injected.
 */

/** Why a home or config operation failed: bad input (exit 2) or an unmet precondition (exit 3). */
export type HomeErrorKind = "usage" | "precondition";

/** A problem with the learn-rig home, the library or `config.json`. */
export class HomeError extends Error {
  override readonly name: string = "HomeError";
  readonly kind: HomeErrorKind;

  constructor(kind: HomeErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.kind = kind;
  }
}

export type HomeEnv = Readonly<Record<string, string | undefined>>;

/** Where a resolved value came from, for `rig config path`. */
export type ValueSource = "flag" | "env" | "setting" | "default";

export interface Resolved {
  readonly path: string;
  readonly from: ValueSource;
}

function pathLib(platform: PathPlatform) {
  return platform === "win32" ? win32 : posix;
}

function absolute(platform: PathPlatform, value: string, what: string): string {
  const normalized = normalizeAbsolute(platform, value);
  if (normalized === undefined) {
    throw new HomeError(
      "usage",
      `${what} must be an absolute path (\`~\` is not expanded); got "${value}"`,
    );
  }
  return normalized;
}

/** The learn-rig home: `LEARN_RIG_HOME` (absolute), else `<os home>/learn-rig`. */
export function resolveHome(env: HomeEnv, homedir: string, platform: PathPlatform): Resolved {
  const fromEnv = env.LEARN_RIG_HOME;
  if (fromEnv !== undefined && fromEnv !== "") {
    return { path: absolute(platform, fromEnv, "LEARN_RIG_HOME"), from: "env" };
  }
  const base = absolute(platform, homedir, "the OS home folder");
  return { path: pathLib(platform).join(base, "learn-rig"), from: "default" };
}

export interface LibraryInputs {
  /** `--in <dir>` (only `rig new` takes it). */
  readonly inFlag?: string;
  readonly env: HomeEnv;
  /** The `library` setting from `config.json`. */
  readonly setting?: string;
  readonly home: string;
  readonly platform: PathPlatform;
}

/** The rig library: `--in` → `LEARN_RIG_LIBRARY` → the `library` setting → `<home>/rigs`. */
export function resolveLibrary(inputs: LibraryInputs): Resolved {
  const { platform } = inputs;
  if (inputs.inFlag !== undefined) {
    return { path: absolute(platform, inputs.inFlag, "--in"), from: "flag" };
  }
  const fromEnv = inputs.env.LEARN_RIG_LIBRARY;
  if (fromEnv !== undefined && fromEnv !== "") {
    return { path: absolute(platform, fromEnv, "LEARN_RIG_LIBRARY"), from: "env" };
  }
  if (inputs.setting !== undefined) {
    return { path: absolute(platform, inputs.setting, "the library setting"), from: "setting" };
  }
  return { path: homeLayout(inputs.home, platform).rigs, from: "default" };
}

export interface HomeLayout {
  readonly home: string;
  readonly config: string;
  readonly rigs: string;
  readonly jobs: string;
  readonly locks: string;
  readonly cache: string;
  /** One file per running build, with what may change while it runs (FEAT-026). */
  readonly builds: string;
  /** Answer files of running grade jobs, one folder per job (FEAT-012); private to the user. */
  readonly grading: string;
  /** Answers of courses being created from the app, one folder per job (FEAT-029); private too. */
  readonly creating: string;
}

/** The fixed files and folders of a home. */
export function homeLayout(home: string, platform: PathPlatform): HomeLayout {
  const { join } = pathLib(platform);
  return {
    home,
    config: join(home, "config.json"),
    rigs: join(home, "rigs"),
    jobs: join(home, "jobs"),
    locks: join(home, "locks"),
    cache: join(home, "cache"),
    builds: join(home, "builds"),
    grading: join(home, "grading"),
    creating: join(home, "creating"),
  };
}
