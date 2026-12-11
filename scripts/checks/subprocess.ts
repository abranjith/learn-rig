import { inScope } from "./glob.ts";
import { stripComments } from "./strip-comments.ts";
import { type SourceFile, splitLines, type Violation } from "./types.ts";

/** Where the subprocess rule applies (plan §8). Tests may build bad examples, so they are out. */
export const SUBPROCESS_SCOPE = {
  scan: ["packages/*/src/**/*.{ts,tsx}", "apps/*/src/**/*.{ts,tsx}", "scripts/**/*.ts"],
  exclude: ["**/*.test.ts", "**/*.test.tsx", "**/test/**"],
} as const;

const FIX = "Call execa with a program and an argument array (plan §8).";

/**
 * `code` rules run on text with comments and string contents blanked; `source` rules need the
 * string contents (module names) and run on text with only comments blanked.
 */
const RULES: readonly {
  readonly regex: RegExp;
  readonly message: string;
  readonly on: "code" | "source";
}[] = [
  {
    regex: /\bshell\s*:\s*(?:true\b|["'`])/g,
    message: `Subprocess option runs a shell. ${FIX}`,
    on: "code",
  },
  {
    regex: /\bexecaCommand(?:Sync)?\b/g,
    message: `Command-string form of execa parses a shell-like string. ${FIX}`,
    on: "code",
  },
  {
    regex: /(?<![\w$])(?:\$|execa(?:Sync|Node)?)\s*`/g,
    message: `Template-literal form of execa builds the command from a string. ${FIX}`,
    on: "code",
  },
  {
    regex: /\b(?:require|import)\s*\(\s*["'](?:node:)?child_process["']\s*\)/g,
    message: `Direct child-process module use. ${FIX}`,
    on: "source",
  },
];

/** Reports shell-string subprocess calls in production code and scripts. */
export function checkSubprocess(files: readonly SourceFile[]): Violation[] {
  const violations: Violation[] = [];
  for (const file of files) {
    if (!inScope(file.path, SUBPROCESS_SCOPE)) {
      continue;
    }
    const views = {
      code: splitLines(stripComments(file.text, "js", { blankStrings: true })),
      source: splitLines(stripComments(file.text)),
    };
    views.source.forEach((_, index) => {
      for (const { regex, message, on } of RULES) {
        for (const match of (views[on][index] ?? "").matchAll(regex)) {
          violations.push({
            check: "subprocess",
            file: file.path,
            line: index + 1,
            match: match[0],
            message,
          });
        }
      }
    });
  }
  return violations;
}
