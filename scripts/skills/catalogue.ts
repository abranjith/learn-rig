import { splitFrontMatter } from "@learn-rig/contract";
import { parse } from "yaml";
import { z } from "zod";
import { skillName } from "./lock.ts";

const metadata = z.strictObject({
  name: skillName,
  description: z
    .string()
    .min(1)
    .max(1024)
    .regex(/^[^\r\n]+$/)
    .refine((s) => !!s.trim()),
});
export function parseSkillFrontMatter(text: string) {
  const { frontMatter, body } = splitFrontMatter(text);
  if (!frontMatter || !body.trim()) throw Error("Provide front matter and a non-empty skill body");
  return metadata.parse(parse(frontMatter));
}
export function parseCatalogueNames(text: string) {
  const rows: { name: string; line: number }[] = [];
  let inside = false,
    table = false;
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (/^#{1,6} /.test(line)) {
      if (inside) break;
      inside = line.trim() === "## Catalogue";
    } else if (inside && line.trimStart().startsWith("|")) {
      table = true;
      const name = /^\s*\|\s*\[([^\]]+)\]\([^)]+\)\s*\|/.exec(line)?.[1];
      if (name) rows.push({ name, line: i + 1 });
    } else if (table) break;
  }
  return rows;
}
