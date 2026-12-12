import { z } from "zod";
import { contentIdSchema } from "../ids.js";
import type { BlockKind } from "./types.js";

/** Space-separated source ids, as written in a `cite` attribute. */
export const citeAttributeSchema = z
  .string()
  .regex(/^\s*[a-z0-9]+(?:-[a-z0-9]+)*(?:\s+[a-z0-9]+(?:-[a-z0-9]+)*)*\s*$/, {
    message: "cite must list source ids separated by spaces",
  });

export const proseKind: BlockKind = {
  id: "prose",
  version: "1.0.0",
  category: "block",
  core: true,
  attributes: z.strictObject({}),
  guidance:
    "Plain Markdown: paragraphs, lists, emphasis, inline code, code blocks and links. No raw HTML and no images. Link to another node with `node:<node-id>` or `node:<node-id>/L<n>`.",
};

export const hunchKind: BlockKind = {
  id: "hunch",
  version: "1.0.0",
  category: "block",
  core: true,
  attributes: z.strictObject({}),
  guidance:
    "Opens every layer: one short prediction question the learner answers before reading, then a nested `reveal` container with the answer. Wrong guesses are expected; it earns no XP and needs no citation.",
};

export const beatKind: BlockKind = {
  id: "beat",
  version: "1.0.0",
  category: "block",
  core: true,
  attributes: z.strictObject({
    id: contentIdSchema.optional(),
    cite: citeAttributeSchema.optional(),
  }),
  guidance:
    'One step of a layer: one idea in a few short paragraphs. Every layer has 3 to 6 beats. Give each beat an id (`{#b1}`) and cite the source records it rests on (`cite="s1 s2"`).',
};

export const calloutKind: BlockKind = {
  id: "callout",
  version: "1.0.0",
  category: "block",
  core: false,
  attributes: z.strictObject({ type: z.enum(["note", "tip", "warning"]) }),
  guidance:
    "A highlighted aside inside a beat. `type` is `note`, `tip` or `warning`. Keep it to one or two sentences.",
};

export const compareKind: BlockKind = {
  id: "compare",
  version: "1.0.0",
  category: "block",
  core: false,
  attributes: z.strictObject({}),
  guidance:
    "A comparison table inside a beat: one Markdown table with at least two columns and one row. Use it to contrast options side by side.",
};

export const diagramKind: BlockKind = {
  id: "diagram",
  version: "1.0.0",
  category: "block",
  core: false,
  attributes: z.strictObject({}),
  guidance:
    "A Mermaid diagram inside a beat, written as a fenced code block with the language `mermaid`. Keep it small enough to read without zooming.",
};

export const analogyKind: BlockKind = {
  id: "analogy",
  version: "1.0.0",
  category: "block",
  core: false,
  attributes: z.strictObject({
    familiar: z.string().min(1).max(200).optional(),
    concept: z.string().min(1).max(200).optional(),
  }),
  guidance:
    "Maps the concept onto something from everyday life, inside a beat. Set `familiar` (the everyday thing) and `concept`, explain the mapping, and always end with a `breaks` leaf saying where the analogy stops holding. Analogies need no citation.",
};

export const cheatsheetKind: BlockKind = {
  id: "cheatsheet",
  version: "1.0.0",
  category: "block",
  core: false,
  attributes: z.strictObject({}),
  guidance:
    'An optional summary after the beats: one `row` leaf per fact, `::row[definition]{#r1 term="..." cite="s1"}`. Rows cite sources like beats do; flashcards may be made from them.',
};

/** Attributes of a cheat-sheet row. */
export const cheatsheetRowAttributesSchema = z.strictObject({
  id: contentIdSchema.optional(),
  term: z.string().min(1).max(200).optional(),
  cite: citeAttributeSchema.optional(),
});
