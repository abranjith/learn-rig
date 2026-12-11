import { type SourceFile, splitLines, type Violation } from "./types.ts";

/** User names that are clearly placeholders in documentation and examples. */
const PLACEHOLDER_NAMES = new Set([
  "user",
  "username",
  "name",
  "you",
  "me",
  "someone",
  "example",
  "runner",
  "default",
  "public",
  "shared",
]);

const PATH_PATTERNS: readonly { readonly regex: RegExp; readonly kind: string }[] = [
  { regex: /\b[A-Za-z]:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/)([^\\/\s"'`<>|]+)/g, kind: "Windows" },
  { regex: /(?<![\w.~:-])\/Users\/([^/\s"'`<>|]+)/g, kind: "macOS" },
  { regex: /(?<![\w.~:-])\/home\/([^/\s"'`<>|]+)/g, kind: "Linux" },
];

function isPlaceholder(name: string): boolean {
  return /^[<$%{[]/.test(name) || PLACEHOLDER_NAMES.has(name.toLowerCase());
}

/** True when the text looks binary (contains a NUL byte near the start). */
export function looksBinary(text: string): boolean {
  return text.slice(0, 8000).includes("\u0000");
}

/** Reports absolute paths into a real user's home folder in any repository file. */
export function checkPersonalPaths(files: readonly SourceFile[]): Violation[] {
  const violations: Violation[] = [];
  for (const file of files) {
    if (looksBinary(file.text)) {
      continue;
    }
    splitLines(file.text).forEach((line, index) => {
      for (const { regex, kind } of PATH_PATTERNS) {
        for (const match of line.matchAll(regex)) {
          const name = match[1] ?? "";
          if (isPlaceholder(name)) {
            continue;
          }
          violations.push({
            check: "personal-paths",
            file: file.path,
            line: index + 1,
            match: match[0],
            message: `${kind} home-folder path for user "${name}". Use a relative path, ~, or a placeholder such as <user> (plan §6, open source).`,
          });
        }
      }
    });
  }
  return violations;
}
