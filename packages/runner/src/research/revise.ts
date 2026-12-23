import {
  applyPlanEdits,
  blockedSites,
  CURRICULUM_FILE,
  curriculumSchema,
  type Diagnostic,
  error,
  hostAllowed,
  lessonTopics,
  type ResearchReference,
  type Rig,
  ROOT_FIELD,
  siteFromInput,
  siteOf,
} from "@learn-rig/contract";
import { parse } from "yaml";
import { z } from "zod";
import type { IdAssignment } from "../ids/reserve.js";
import type { VerifyInput } from "../ops/types.js";
import { planWrites } from "../plan/write-plan.js";
import { checkProposedPages } from "./check-proposed.js";
import { type DesignerResearch, RESEARCH_NOTES_FILE, researchFileText } from "./references.js";

/**
 * The research side of `rig revise` on a proposed plan (FEAT-025): what the open run may see of
 * the plan's sources, which topics it wants researched, and what it changes in the research
 * notes. Nothing that came from a private source is ever staged.
 */

/** Topics whose sources the note wants changed; the agent writes it. */
export const REQUESTS_FILE = "research-requests.json";
/** The pages each topic has now; the runner writes it. */
export const CURRENT_SOURCES_FILE = "current-sources.json";

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** Every topic with its web pages, and only the number of the learner's own notes. */
export function currentSources(rig: Rig): string {
  return json({
    topics: lessonTopics(rig.curriculum).map(({ node }) => {
      const planned = rig.content.get(node.id)?.planned ?? [];
      const pages = planned.flatMap(({ via, title }) =>
        via.type === "web" ? [{ url: via.url, title }] : [],
      );
      const ownNotes = planned.length - pages.length;
      return { id: node.id, pages, ...(ownNotes === 0 ? {} : { ownNotes }) };
    }),
  });
}

/** The research notes in the form the agent writes them. */
export function currentResearch(rig: Rig): string {
  const { leftOut = [], references = [], questions = [], avoid = [] } = rig.research ?? {};
  return json({
    leftOut,
    references: references.map(({ url, title, why }) => ({ url, title, why })),
    questions,
    avoid,
  });
}

const requestsSchema = z.strictObject({ topics: z.array(z.string()).max(500) });

/** Reads the agent's list of topics. No file means that no topic needs other sources. */
export function parseRequests(text: string | undefined): {
  readonly topics: readonly string[];
  readonly problem?: Diagnostic;
} {
  if (text === undefined) return { topics: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = undefined;
  }
  const parsed = requestsSchema.safeParse(raw);
  return parsed.success
    ? { topics: parsed.data.topics }
    : {
        topics: [],
        problem: error(
          "designer.requests.invalid",
          REQUESTS_FILE,
          ROOT_FIELD,
          `${REQUESTS_FILE} must be { "topics": ["<topic id>", ...] } and nothing else`,
        ),
      };
}

/** The final ids of the topics the agent named, or what is wrong with them. */
export function requestedTopics(input: {
  readonly topics: readonly string[];
  readonly curriculumText: string;
  readonly headTopics: ReadonlySet<string>;
  readonly assignments: readonly IdAssignment[];
}): { readonly topics: string[]; readonly diagnostics: Diagnostic[] } {
  const none = { topics: [], diagnostics: [] };
  if (input.topics.length === 0) return none;
  let value: unknown;
  try {
    value = parse(input.curriculumText);
  } catch {
    return none;
  }
  const outline = curriculumSchema.safeParse(value);
  // The loader reports what is wrong with the outline.
  if (!outline.success) return none;
  const known = new Set(lessonTopics(outline.data).map(({ node }) => node.id));
  const assigned = new Map(
    input.assignments
      .filter(({ namespace }) => namespace === "node")
      // The first id a name was given counts, as for renamed topics.
      .toReversed()
      .map((entry) => [entry.suggested, entry.assigned]),
  );
  const topics = new Set<string>();
  const diagnostics: Diagnostic[] = [];
  for (const [index, id] of input.topics.entries()) {
    const final = input.headTopics.has(id) ? id : (assigned.get(id) ?? id);
    if (known.has(final)) {
      topics.add(final);
    } else {
      diagnostics.push(
        error(
          "designer.requests.invalid",
          REQUESTS_FILE,
          `topics[${index}]`,
          `\`${id}\` is not a topic in ${CURRICULUM_FILE} that takes sources`,
        ),
      );
    }
  }
  return { topics: [...topics], diagnostics };
}

/** The course once the sites the agent added are blocked, and the files that change with them. */
export interface BlockedCourse {
  readonly rig: Rig;
  readonly writes: Readonly<Record<string, string | null>>;
  readonly notes: readonly string[];
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Blocks the sites the agent added, exactly as `rig plan edit --block-site` does. Entries it
 * removed stay: only the learner takes a block away.
 */
export async function blockAdded(
  head: Rig,
  avoid: readonly string[] | undefined,
  readHead: (path: string) => Promise<string | undefined>,
): Promise<BlockedCourse> {
  const blocked = blockedSites(head);
  const diagnostics: Diagnostic[] = [];
  const refuse = (message: string) =>
    diagnostics.push(error("designer.avoid.invalid", RESEARCH_NOTES_FILE, "avoid", message));
  const added: string[] = [];
  for (const text of avoid ?? []) {
    const input = siteFromInput(text);
    if ("problem" in input) {
      refuse(`\`${text}\` ${input.problem}`);
    } else if (!hostAllowed(input.site, [...blocked, ...added])) {
      added.push(input.site);
    }
  }
  const same = { rig: head, writes: {}, notes: [], diagnostics };
  if (diagnostics.length > 0 || added.length === 0) return same;
  const result = applyPlanEdits(
    head,
    added.map((site) => ({ type: "block-site" as const, site })),
  );
  for (const { message } of result.problems) refuse(message);
  if (result.next === undefined) return same;
  return {
    rig: result.next,
    writes: await planWrites(head, result.next, readHead),
    notes: result.notes.map(({ message }) => message),
    diagnostics,
  };
}

/** The text of `research.yaml`, or undefined when the agent changed nothing in the notes. */
export async function revisedResearch(input: {
  readonly head: Rig;
  /** Every blocked site, the added ones included. */
  readonly avoid: readonly string[];
  readonly research: DesignerResearch;
  readonly taskId: string;
  readonly verify: VerifyInput;
  readonly clock: () => Date;
}): Promise<{ readonly text?: string; readonly notes: readonly string[] }> {
  const { head, avoid, research, verify } = input;
  const before = head.research;
  const known = new Map((before?.references ?? []).map((entry) => [entry.url, entry]));
  const checked = await checkProposedPages({
    taskId: input.taskId,
    attempt: verify.attempt,
    proposed: research.references.filter(({ url }) => !known.has(url)),
    opened: verify.opened,
    avoid,
    openPage: verify.openPage,
    clock: input.clock,
    log: verify.log,
  });
  const found = new Map(checked.readable.map(({ url, source }) => [url, source]));
  const references = new Map<string, ResearchReference>();
  for (const { url } of research.references) {
    const kept = known.get(url);
    const source = found.get(url);
    if (kept !== undefined) {
      references.set(url, kept);
    } else if (source?.via.type === "web" && !hostAllowed(siteOf(source.via.url) ?? "", avoid)) {
      const { title, why, openedAt, published } = source;
      references.set(source.via.url, {
        url: source.via.url,
        title,
        why,
        openedAt,
        ...(published === undefined ? {} : { published }),
      });
    }
  }
  const after = {
    leftOut: research.leftOut,
    references: [...references.values()],
    avoid,
    questions: research.questions,
  };
  const { leftOut = [], references: refs = [], questions = [], avoid: blocked = [] } = before ?? {};
  const unchanged =
    JSON.stringify([leftOut, refs, blocked, questions]) ===
    JSON.stringify([after.leftOut, after.references, after.avoid, after.questions]);
  return {
    ...(unchanged ? {} : { text: researchFileText(after) }),
    notes: checked.refused.map(
      ({ url, problem }) =>
        `Not added to the references: ${url.slice(0, 250)} (${problem.message.slice(0, 250).replace(/\.$/, "")})`,
    ),
  };
}
