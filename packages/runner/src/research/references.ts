import {
  MAX_LEFT_OUT,
  MAX_REFERENCES,
  MAX_RESEARCH_QUESTIONS,
  type ResearchNotes,
  type ResearchReference,
} from "@learn-rig/contract";
import { stringify } from "yaml";
import { z } from "zod";
import type { ProposedPage } from "./check-proposed.js";
import { plainLine } from "./check-proposed.js";

/**
 * `research.json`, which the Designer writes next to a researched outline (FEAT-024): what it
 * left out, the references it rests on and questions for the learner. The runner checks the
 * references and writes `research.yaml` itself.
 */
export const RESEARCH_NOTES_FILE = "research.json";

const MAX_PROPOSED = 20;
const text = z.string().default("");

const researchJsonSchema = z.object({
  leftOut: z.array(z.object({ title: text, why: text })).default([]),
  references: z
    .array(z.object({ url: z.string().min(1).max(2048), title: z.string().nullish(), why: text }))
    .max(MAX_PROPOSED)
    .default([]),
  questions: z.array(z.string()).default([]),
  /** Only `revise` reads it. */
  avoid: z.array(z.string().max(300)).max(200).optional(),
});

export interface DesignerResearch {
  readonly leftOut: ResearchNotes["leftOut"];
  readonly questions: readonly string[];
  readonly references: readonly ProposedPage[];
  /** Sites the learner doesn't want, as the agent wrote them; absent when it wrote no list. */
  readonly avoid?: readonly string[];
  /** Why the file can't be used, when it can't. */
  readonly problem?: string;
}

const NOTHING = { leftOut: [], questions: [], references: [] };

/** Reads the agent's file. A bad one is a problem to report, never a reason to lose the outline. */
export function parseDesignerResearch(file: string | undefined): DesignerResearch {
  if (file === undefined) {
    return { ...NOTHING, problem: `${RESEARCH_NOTES_FILE} is missing` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(file);
  } catch {
    return { ...NOTHING, problem: `${RESEARCH_NOTES_FILE} is not valid JSON` };
  }
  const parsed = researchJsonSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ...NOTHING,
      problem: `${RESEARCH_NOTES_FILE} has the wrong format (${issue?.path.join(".")}: ${issue?.message})`,
    };
  }
  const { leftOut, references, questions, avoid } = parsed.data;
  return {
    ...(avoid === undefined ? {} : { avoid }),
    leftOut: leftOut
      .map(({ title, why }) => ({ title: plainLine(title, 200), why: plainLine(why, 300) }))
      .filter(({ title, why }) => title !== "" && why !== "")
      .slice(0, MAX_LEFT_OUT),
    questions: questions
      .map((question) => plainLine(question, 500))
      .filter((question) => question !== "")
      .slice(0, MAX_RESEARCH_QUESTIONS),
    references: references.map(({ url, title, why }) => ({
      url,
      why,
      ...(title == null ? {} : { title }),
    })),
  };
}

/** The text of `research.yaml`; empty lists are left out. */
export function researchFileText(input: {
  readonly leftOut: ResearchNotes["leftOut"];
  readonly references: readonly ResearchReference[];
  readonly avoid: readonly string[];
  readonly questions: readonly string[];
}): string {
  const { leftOut, avoid, questions } = input;
  const references = input.references.slice(0, MAX_REFERENCES);
  return stringify(
    {
      ...(leftOut.length === 0 ? {} : { leftOut }),
      references,
      ...(avoid.length === 0 ? {} : { avoid }),
      ...(questions.length === 0 ? {} : { questions }),
    },
    { lineWidth: 0 },
  );
}
