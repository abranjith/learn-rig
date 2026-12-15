import {
  contentIdSchema,
  type Diagnostic,
  error,
  formatPath,
  getPracticeKind,
  ROOT_FIELD,
} from "@learn-rig/contract";
import { parseDocument } from "yaml";
import { z } from "zod";

const questionSchema = z.strictObject({
  id: z.string().trim().min(1).max(200),
  kind: contentIdSchema.default("choice"),
  tests: contentIdSchema,
  payload: z.record(z.string(), z.unknown()),
});

export const questionFileSchema = z.strictObject({ items: z.array(questionSchema).max(500) });
export const bridgeQuestionFileSchema = z.strictObject({
  items: z.array(questionSchema.extend({ bridge: contentIdSchema })).max(500),
});

export function parseQuestions<S extends z.ZodType<{ items: z.output<typeof questionSchema>[] }>>(
  text: string | undefined,
  schema: S,
  file: string,
  diagnostics: Diagnostic[],
): z.output<S>["items"] {
  if (text === undefined) return [];
  const document = parseDocument(text);
  const problem = document.errors[0];
  if (problem !== undefined) {
    diagnostics.push(error("author.questions.invalid", file, ROOT_FIELD, problem.message));
    return [];
  }
  const result = schema.safeParse(document.toJS());
  if (!result.success) {
    for (const issue of result.error.issues) {
      diagnostics.push(
        error(
          "author.questions.invalid",
          file,
          formatPath(issue.path.map((key) => (typeof key === "symbol" ? String(key) : key))) ||
            ROOT_FIELD,
          issue.message,
        ),
      );
    }
    return [];
  }
  for (const [index, item] of result.data.items.entries()) {
    const kind = getPracticeKind(item.kind);
    if (kind === undefined || !kind.payload.safeParse(item.payload).success) {
      diagnostics.push(
        error(
          "author.questions.invalid",
          file,
          `items[${index}].payload`,
          `invalid payload for question kind "${item.kind}"`,
        ),
      );
    }
  }
  return result.data.items;
}
