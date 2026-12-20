import { parseSync, Visitor } from "oxc-parser";
import { z } from "zod";
import { matchesAny } from "./glob.ts";
import { findBannedTerms } from "./match-vocabulary.ts";
import { CheckSetupError, type SourceFile, splitLines, type Violation } from "./types.ts";

const strings = z.array(z.string().min(1));
export const vocabularySchema = z.object({
  banned: z
    .array(
      z.object({
        term: z.string().min(1),
        pattern: z
          .string()
          .min(1)
          .refine((source) => {
            try {
              new RegExp(source);
              return true;
            } catch {
              return false;
            }
          })
          .optional(),
      }),
    )
    .min(1),
  scan: strings,
  copy: strings,
  exclude: strings,
  attributes: strings,
});
type Config = z.infer<typeof vocabularySchema>;

export { findBannedTerms };
export function checkVocabulary(files: readonly SourceFile[], config: Config) {
  const violations: Violation[] = [];
  for (const { path: file, text } of files) {
    const copy = matchesAny(file, config.copy);
    if ((!copy && !matchesAny(file, config.scan)) || matchesAny(file, config.exclude)) continue;
    const { program, errors, comments } = parseSync(file, text, { lang: "tsx" });
    if (errors.length) throw new CheckSetupError(`${file}: ${errors[0]?.message}`);
    const lineAt = (offset: number) => splitLines(text.slice(0, offset)).length;
    const allowed = new Set(
      comments
        .filter((c) => c.type === "Line" && /^\s*vocabulary-allow-next-line:\s*\S/.test(c.value))
        .map((c) => lineAt(c.end) + 1),
    );
    const seen = new Set<string>();
    function inspect(value: string, start: number) {
      const first = lineAt(start);
      if (allowed.has(first)) return;
      for (const { term, match, index } of findBannedTerms(value, config.banned)) {
        const line = first + splitLines(value.slice(0, index)).length - 1;
        const key = `${line}:${term}`;
        if (seen.has(key)) continue;
        seen.add(key);
        violations.push({
          file,
          line,
          match,
          check: "vocabulary",
          message:
            'Banned term "' +
            term +
            '" in shell copy. Use the shell word from learn-rig-voice (vocabulary.md).',
        });
      }
    }
    const attributes: boolean[] = [];
    const active = () => copy || attributes.at(-1);
    new Visitor({
      JSXAttribute(node) {
        attributes.push(config.attributes.includes(node.name.name as string));
      },
      "JSXAttribute:exit"() {
        attributes.pop();
      },
      JSXText(node) {
        inspect(node.value, node.start);
      },
      Literal(node) {
        if (active() && typeof node.value === "string") inspect(node.value, node.start);
      },
      TemplateElement(node) {
        if (active()) inspect(node.value.cooked ?? node.value.raw, node.start);
      },
    }).visit(program);
  }
  return violations;
}
