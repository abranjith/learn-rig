/**
 * Minimal glob matching for check configuration: `**` (any number of path segments),
 * `*` (anything but `/`), `?` (one character but `/`) and `{a,b}` alternatives.
 * Paths are matched in POSIX form.
 */
export function globToRegExp(glob: string): RegExp {
  let pattern = "";
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob.charAt(index);
    if (char === "*") {
      if (glob.charAt(index + 1) === "*") {
        const atSegmentEnd = glob.charAt(index + 2) === "/";
        pattern += atSegmentEnd ? "(?:.*/)?" : ".*";
        index += atSegmentEnd ? 2 : 1;
      } else {
        pattern += "[^/]*";
      }
    } else if (char === "?") {
      pattern += "[^/]";
    } else if (char === "{") {
      const close = glob.indexOf("}", index);
      if (close === -1) {
        pattern += "\\{";
      } else {
        const options = glob.slice(index + 1, close).split(",");
        pattern += `(?:${options.map(escapeRegExp).join("|")})`;
        index = close;
      }
    } else {
      pattern += escapeRegExp(char);
    }
  }
  return new RegExp(`^${pattern}$`);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.+^${}()|[\]\\]/g, "\\$&");
}

/** True when `path` matches at least one of `globs`. */
export function matchesAny(path: string, globs: readonly string[]): boolean {
  return globs.some((glob) => globToRegExp(glob).test(path));
}

/** True when `path` matches a `scan` glob and no `exclude` glob. */
export function inScope(
  path: string,
  scope: { readonly scan: readonly string[]; readonly exclude?: readonly string[] },
): boolean {
  return matchesAny(path, scope.scan) && !matchesAny(path, scope.exclude ?? []);
}
