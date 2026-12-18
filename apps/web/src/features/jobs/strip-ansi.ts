/* biome-ignore-all lint/suspicious/noControlCharactersInRegex: ANSI escape syntax uses control bytes. */
const escapedStrings =
  /(?:\x1b\]|\x9d)[\s\S]*?(?:\x07|\x1b\\|\x9c|$)|(?:\x1b[P^_X]|[\x90\x98\x9e\x9f])[\s\S]*?(?:\x1b\\|\x9c|$)/g;
const controls =
  /(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]|\x1b[ -/]*[0-~]|[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g;

/** Plain-text terminal output, preserving CRLF and the final update on a carriage-returned line. */
export function stripAnsi(text: string): string {
  return text
    .replace(escapedStrings, "")
    .replace(controls, "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.slice(line.lastIndexOf("\r") + 1))
    .join("\n");
}
