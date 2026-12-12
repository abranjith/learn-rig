import { posix, win32 } from "node:path";
import { type AgentPlatform, isAbsoluteFor } from "../../agent/types.js";

/**
 * `native`: spawned directly (`.exe`/`.com`, or any file on POSIX). `cmd-shim`: a `.cmd`/`.bat`
 * file (npm-installed CLI), run through `cmd.exe` by execa, with a shorter command-line limit.
 * `script`: any other `PATHEXT` type.
 */
export type ExecutableKind = "native" | "cmd-shim" | "script";

export interface ResolvedExecutable {
  readonly path: string;
  readonly kind: ExecutableKind;
}

type Env = Readonly<Record<string, string | undefined>>;

const DEFAULT_PATHEXT = ".COM;.EXE;.BAT;.CMD";

/** Reads an environment variable; Windows names are case-insensitive. */
export function getEnv(env: Env, name: string, platform: AgentPlatform): string | undefined {
  if (platform !== "win32") {
    return env[name];
  }
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(env)) {
    if (key.toLowerCase() === wanted && value !== undefined) {
      return value;
    }
  }
  return undefined;
}

function kindOf(path: string, platform: AgentPlatform): ExecutableKind {
  if (platform !== "win32") {
    return "native";
  }
  const ext = win32.extname(path).toLowerCase();
  if (ext === ".exe" || ext === ".com") {
    return "native";
  }
  return ext === ".cmd" || ext === ".bat" ? "cmd-shim" : "script";
}

function windowsExtensions(env: Env): string[] {
  const raw = getEnv(env, "PATHEXT", "win32") ?? DEFAULT_PATHEXT;
  const exts = raw
    .split(";")
    .map((ext) => ext.trim().toLowerCase())
    .filter((ext) => /^\.[a-z0-9]+$/.test(ext));
  const unique = [...new Set(exts.length > 0 ? exts : DEFAULT_PATHEXT.toLowerCase().split(";"))];
  // `.exe` wins over `.cmd`/`.bat` in the same folder (a native install beside an npm shim).
  return unique.includes(".exe") ? [".exe", ...unique.filter((ext) => ext !== ".exe")] : unique;
}

/** Candidates for one base path: on Windows, the name as given (when it has an extension) and each PATHEXT form. */
function candidates(base: string, platform: AgentPlatform, env: Env): string[] {
  if (platform !== "win32") {
    return [base];
  }
  const exts = windowsExtensions(env);
  const own = win32.extname(base).toLowerCase();
  const withExt = exts.map((ext) => `${base}${ext}`);
  return own !== "" && exts.includes(own) ? [base, ...withExt] : withExt;
}

/**
 * Finds an executable the way the OS shell would, without a shell. An absolute `name` is
 * checked as is; a bare name is searched in each `PATH` entry (`PATHEXT` on Windows). A
 * relative path with separators is never resolved. Returns null when nothing is found.
 */
export function resolveExecutable(
  name: string,
  env: Env,
  platform: AgentPlatform,
  exists: (path: string) => boolean,
): ResolvedExecutable | null {
  if (name === "" || name.includes("\0")) {
    return null;
  }
  const paths = platform === "win32" ? win32 : posix;
  const find = (base: string): ResolvedExecutable | null => {
    for (const candidate of candidates(base, platform, env)) {
      if (exists(candidate)) {
        return { path: candidate, kind: kindOf(candidate, platform) };
      }
    }
    return null;
  };
  if (paths.isAbsolute(name)) {
    return isAbsoluteFor(platform, paths.normalize(name)) ? find(paths.normalize(name)) : null;
  }
  if (/[\\/]/.test(name)) {
    return null;
  }
  const delimiter = platform === "win32" ? ";" : ":";
  const entries = (getEnv(env, "PATH", platform) ?? "").split(delimiter);
  for (const raw of entries) {
    const dir = raw.trim().replace(/^"(.*)"$/, "$1");
    if (dir === "" || !paths.isAbsolute(dir)) {
      continue;
    }
    const found = find(paths.join(dir, name));
    if (found !== null) {
      return found;
    }
  }
  return null;
}
