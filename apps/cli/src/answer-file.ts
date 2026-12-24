import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import type { z } from "zod";
import { UsageError } from "./errors.js";

/** The largest answer file the CLI reads. */
export const MAX_ANSWER_FILE_BYTES = 256 * 1024;

/**
 * Reads a YAML or JSON answer file and checks it against a schema. Problems name the file and
 * the field, never the text in it (answer text stays out of logs and error messages).
 */
export async function readAnswerFile<T>(
  cwd: string,
  path: string,
  schema: z.ZodType<T>,
  flag: string,
): Promise<T> {
  const full = resolve(cwd, path);
  let size: number;
  try {
    size = (await stat(full)).size;
  } catch {
    throw new UsageError(`${flag}: no such file: ${full}`);
  }
  if (size > MAX_ANSWER_FILE_BYTES) {
    throw new UsageError(
      `${flag}: ${full} is ${size} bytes; the limit is ${MAX_ANSWER_FILE_BYTES} bytes`,
    );
  }
  let raw: unknown;
  try {
    raw = parseYaml(await readFile(full, "utf8"));
  } catch {
    throw new UsageError(`${flag}: ${full} is not valid YAML or JSON`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const lines = parsed.error.issues.slice(0, 10).map((issue) => {
      const field = issue.path.map(String).join(".");
      return `  ${field === "" ? "(root)" : field}: ${issue.message}`;
    });
    throw new UsageError(`${flag}: ${full} does not fit:\n${lines.join("\n")}`);
  }
  return parsed.data;
}
