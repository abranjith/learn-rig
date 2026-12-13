import { posix, win32 } from "node:path";

/**
 * Path rules that differ by OS. Pure code takes the platform as an argument, so tests cover both
 * Windows and POSIX on any machine.
 */
export type PathPlatform = "win32" | "posix";

/** Maps `process.platform` to the path family it uses. */
export function toPathPlatform(platform: NodeJS.Platform): PathPlatform {
  return platform === "win32" ? "win32" : "posix";
}

/** True for a UNC or device path (`\\server\share`, `//server/share`, `\\?\C:\`). */
export function isUncPath(path: string): boolean {
  return /^[\\/]{2}/.test(path);
}

/**
 * True when `path` is absolute and already normalized for the platform: a drive-letter path on
 * Windows (never UNC), a `/`-rooted path on POSIX, with no `.`/`..` segments, doubled
 * separators or trailing separator (except a root).
 */
export function isAbsoluteFor(platform: PathPlatform, path: string): boolean {
  if (path.includes("\0")) {
    return false;
  }
  if (platform === "win32") {
    if (isUncPath(path) || !/^[A-Za-z]:\\/.test(path)) {
      return false;
    }
    if (win32.normalize(path) !== path) {
      return false;
    }
    return path.length === 3 || !path.endsWith("\\");
  }
  if (!path.startsWith("/") || posix.normalize(path) !== path) {
    return false;
  }
  return path === "/" || !path.endsWith("/");
}

/** True when `child` is `parent` or lies inside it (case-insensitive on Windows). */
export function isSameOrInside(platform: PathPlatform, child: string, parent: string): boolean {
  const fold = (value: string) => (platform === "win32" ? value.toLowerCase() : value);
  const sep = platform === "win32" ? "\\" : "/";
  const c = fold(child);
  const p = fold(parent);
  if (c === p) {
    return true;
  }
  return c.startsWith(p.endsWith(sep) ? p : `${p}${sep}`);
}

/**
 * Normalizes an absolute path for the platform (resolves `.`/`..`, removes a trailing separator)
 * or returns undefined when it is relative, UNC or contains NUL. `~` is never expanded.
 */
export function normalizeAbsolute(platform: PathPlatform, path: string): string | undefined {
  if (path.includes("\0") || isUncPath(path)) {
    return undefined;
  }
  const lib = platform === "win32" ? win32 : posix;
  if (!lib.isAbsolute(path) || (platform === "win32" && !/^[A-Za-z]:[\\/]/.test(path))) {
    return undefined;
  }
  let normalized = lib.normalize(path);
  const minLength = platform === "win32" ? 3 : 1;
  while (normalized.length > minLength && /[\\/]$/.test(normalized)) {
    normalized = normalized.slice(0, -1);
  }
  return isAbsoluteFor(platform, normalized) ? normalized : undefined;
}
