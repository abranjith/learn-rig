import {
  CURRICULUM_FILE,
  type Curriculum,
  type Diagnostic,
  error,
  NODES_DIR,
  type Rig,
  ROOT_FIELD,
} from "@learn-rig/contract";
import { parse } from "yaml";
import { z } from "zod";
import type { IdAssignment } from "../ids/reserve.js";
import { movesFor } from "../ops/approve.js";

/**
 * Topics that keep their subject but get a new id in a proposed topic list (FEAT-024). The agent
 * names them in `renames.json`; the runner moves their folders, so their sources move with them.
 */
export const RENAMES_FILE = "renames.json";

const renamesSchema = z.array(z.object({ from: z.string(), to: z.string() }));
export type Renames = z.infer<typeof renamesSchema>;

function problem(field: string, message: string): Diagnostic {
  return error("designer.renames.invalid", RENAMES_FILE, field, message);
}

/** Reads the agent's file. No file means no renames. */
export function parseRenames(text: string | undefined): {
  readonly renames: Renames;
  readonly problem?: Diagnostic;
} {
  if (text === undefined) {
    return { renames: [] };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = undefined;
  }
  const parsed = renamesSchema.safeParse(raw);
  return parsed.success
    ? { renames: parsed.data }
    : {
        renames: [],
        problem: problem(
          ROOT_FIELD,
          `${RENAMES_FILE} must be a JSON list of { "from": "<old id>", "to": "<new id>" }`,
        ),
      };
}

/** Topic id → title, as far as the text can be read; the loader reports the rest. */
function topicsOf(curriculumText: string): Map<string, string> | undefined {
  let value: unknown;
  try {
    value = parse(curriculumText);
  } catch {
    return undefined;
  }
  const outline = z
    .object({
      tracks: z.array(
        z.object({
          nodes: z.array(z.object({ id: z.string(), title: z.string().default("") })),
        }),
      ),
    })
    .safeParse(value);
  return outline.success
    ? new Map(outline.data.tracks.flatMap(({ nodes }) => nodes.map((n) => [n.id, n.title])))
    : undefined;
}

const headTopics = (curriculum: Curriculum | undefined) =>
  new Map(
    (curriculum?.tracks ?? []).flatMap(({ nodes }) => nodes.map((node) => [node.id, node.title])),
  );

export interface FolderPlan {
  /** Files that move, as rig-relative paths. */
  readonly moves: readonly { readonly from: string; readonly to: string }[];
  /** Files of topics that are gone. */
  readonly deletes: readonly string[];
  /** Every folder the plan touches. */
  readonly folders: readonly string[];
  /** One line for each topic that lost its files. */
  readonly notes: readonly string[];
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * What happens to every topic folder at HEAD: it moves with a renamed topic, goes with a dropped
 * one, and stays otherwise. `curriculumText` holds final ids; `assignments` leads from the ids the
 * agent wrote to those.
 */
export function planFolders(input: {
  readonly head: Rig;
  readonly curriculumText: string;
  readonly renames: Renames;
  readonly assignments: readonly IdAssignment[];
}): FolderPlan {
  const { head, renames, assignments } = input;
  const before = headTopics(head.curriculum);
  const after = topicsOf(input.curriculumText);
  const nothing = { moves: [], deletes: [], folders: [], notes: [] };
  if (after === undefined) {
    return { ...nothing, diagnostics: [] };
  }
  const assigned = new Map<string, string>();
  for (const { namespace, suggested, assigned: id } of assignments) {
    if (namespace === "node" && !assigned.has(suggested)) {
      assigned.set(suggested, id);
    }
  }

  const diagnostics: Diagnostic[] = [];
  const finalRenames: { from: string; to: string }[] = [];
  const count = (end: "from" | "to", id: string) => renames.filter((r) => r[end] === id).length;
  for (const [index, { from, to }] of renames.entries()) {
    const at = (end: "from" | "to") => `[${index}].${end}`;
    // An id at HEAD keeps its own folder, so a renamed topic can never take it over.
    const target = before.has(to) ? to : (assigned.get(to) ?? to);
    if (!before.has(from)) {
      diagnostics.push(problem(at("from"), `\`${from}\` is not a topic of the committed course`));
    } else if (after.has(from)) {
      diagnostics.push(
        problem(
          at("from"),
          `\`${from}\` is still in ${CURRICULUM_FILE}; a renamed topic appears under its new id only`,
        ),
      );
    } else if (!after.has(target)) {
      diagnostics.push(problem(at("to"), `\`${to}\` is not a topic in ${CURRICULUM_FILE}`));
    } else if (before.has(to)) {
      diagnostics.push(
        problem(at("to"), `\`${to}\` was already the id of another topic; give the topic a new id`),
      );
    } else if (count("from", from) > 1 || count("to", to) > 1) {
      diagnostics.push(problem(`[${index}]`, "two renames name the same topic; keep one of them"));
    } else {
      finalRenames.push({ from, to: target });
    }
  }
  if (diagnostics.length > 0) {
    return { ...nothing, diagnostics };
  }

  const moves = movesFor(head, finalRenames);
  const renamed = new Set(finalRenames.map(({ from }) => from));
  const deletes: string[] = [];
  const dropped = new Set<string>();
  for (const file of head.files) {
    const [dir, folder, ...rest] = file.split("/");
    if (dir !== NODES_DIR || folder === undefined || rest.length === 0) {
      continue;
    }
    if (!after.has(folder) && !renamed.has(folder)) {
      deletes.push(file);
      dropped.add(folder);
    }
  }
  return {
    moves,
    deletes,
    folders: [...new Set([...finalRenames.flatMap(({ from, to }) => [from, to]), ...dropped])],
    notes: [...dropped].map(
      (id) => `Removed with its saved sources: ${before.get(id) ?? id} (${id})`,
    ),
    diagnostics,
  };
}
