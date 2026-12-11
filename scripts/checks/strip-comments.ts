/**
 * Replaces comments with spaces, keeping every newline so line numbers stay correct.
 * Strings are skipped so `"//"` or `"/*"` inside them is not treated as a comment.
 * `css` mode knows only block comments (CSS has no line comments, and `url(//x)` is valid).
 * With `blankStrings`, string and template-literal contents are blanked too (quotes are kept).
 * This is a scanner for lint checks, not a full parser: regex literals are treated as code.
 */
export function stripComments(
  text: string,
  mode: "js" | "css" = "js",
  options: { readonly blankStrings?: boolean } = {},
): string {
  let output = "";
  let index = 0;
  let quote: string | undefined;
  while (index < text.length) {
    const char = text.charAt(index);
    const next = text.charAt(index + 1);
    if (quote !== undefined) {
      if (char === "\\") {
        output += options.blankStrings ? blank(char + next) : char + next;
        index += 2;
        continue;
      }
      const closes = char === quote || (char === "\n" && quote !== "`");
      output += options.blankStrings && !closes ? blank(char) : char;
      if (closes) {
        quote = undefined;
      }
      index += 1;
      continue;
    }
    if (char === '"' || char === "'" || (char === "`" && mode === "js")) {
      quote = char;
      output += char;
      index += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      const end = text.indexOf("*/", index + 2);
      const stop = end === -1 ? text.length : end + 2;
      output += blank(text.slice(index, stop));
      index = stop;
      continue;
    }
    if (mode === "js" && char === "/" && next === "/") {
      const end = text.indexOf("\n", index);
      const stop = end === -1 ? text.length : end;
      output += blank(text.slice(index, stop));
      index = stop;
      continue;
    }
    output += char;
    index += 1;
  }
  return output;
}

function blank(segment: string): string {
  return segment.replace(/[^\r\n]/g, " ");
}
