import { hashPracticeItem, type PracticeRole } from "@learn-rig/contract";
import { isMap, isSeq, parseDocument, stringify } from "yaml";
import type { IdAssignment, IdReservations } from "./reserve.js";
import {
  appendToSeqEdit,
  applyEdits,
  matchYamlLineEndings,
  type TextEdit,
  updatePairEdit,
} from "./yaml-text.js";

/**
 * Reconciles a regenerated practice pool with the previous one (plan §7): an unchanged question
 * keeps its id, a changed or dropped one is retired (never deleted), and only genuinely new
 * questions get new ids. Used by ops that regenerate a pool (FEAT-006 / FEAT-007). Works on the
 * YAML document, so items outside the scope stay byte-identical.
 */

/** Which items of a node's pool the op regenerated. */
export interface PracticeScope {
  readonly role: PracticeRole;
  /** Only items at this level; undefined = every level. */
  readonly level?: string;
  /** Only items of this bridge overlay; undefined = items without a bridge. */
  readonly bridge?: string;
}

/** A practice item as the agent proposed it; its `id` is only a suggestion. */
export interface ProposedPracticeItem {
  readonly id: string;
  readonly kind: string;
  readonly role: PracticeRole;
  readonly level?: string;
  readonly bridge?: string;
  readonly tests?: string;
  readonly from?: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface ReconcileResult {
  /** The new `practice.yaml` text. */
  readonly text: string;
  /** Previous ids kept because their content is unchanged. */
  readonly kept: readonly string[];
  /** Previous ids now marked `retired: true`. */
  readonly retired: readonly string[];
  /** New items and the ids they got. */
  readonly added: readonly IdAssignment[];
  /** A retained item's references before and after reconciliation. */
  readonly retargeted: readonly RetargetedItem[];
}

type References = Pick<ProposedPracticeItem, "tests" | "from">;

interface RetargetedItem {
  readonly id: string;
  readonly from: References;
  readonly to: References;
}

const referenceKeys = ["tests", "from"] as const;

interface PreviousItem {
  readonly index: number;
  readonly id: string;
  readonly retired: boolean;
  readonly inScope: boolean;
  readonly hash: string | undefined;
  readonly references: References;
}

function inScope(item: Record<string, unknown>, scope: PracticeScope): boolean {
  return (
    item.role === scope.role &&
    (scope.level === undefined || item.level === scope.level) &&
    (item.bridge ?? undefined) === scope.bridge
  );
}

export function cleanItem(item: ProposedPracticeItem, id: string): Record<string, unknown> {
  const out: Record<string, unknown> = { id, kind: item.kind, role: item.role };
  for (const key of ["level", "bridge", "tests", "from"] as const) {
    if (item[key] !== undefined) {
      out[key] = item[key];
    }
  }
  out.payload = item.payload;
  return out;
}

/**
 * Reconciles `proposed` (the regenerated in-scope items) with the previous `practice.yaml`.
 * New ids are claimed for `taskId`; an id the agent reused for new content is never kept.
 */
export async function reconcilePracticeItems(
  previousText: string | undefined,
  proposed: readonly ProposedPracticeItem[],
  scope: PracticeScope,
  reservations: IdReservations,
  taskId: string,
): Promise<ReconcileResult> {
  const doc = parseDocument(previousText ?? "items: []\n", { keepSourceTokens: true });
  if (doc.errors.length > 0) {
    throw new Error(`the previous practice.yaml cannot be parsed: ${doc.errors[0]?.message ?? ""}`);
  }
  let items = doc.get("items", true);
  if (!isSeq(items)) {
    doc.set("items", doc.createNode([]));
    items = doc.get("items", true);
  }
  const raw = (doc.toJS() as { items?: unknown[] }).items ?? [];
  const previous: PreviousItem[] = [];
  for (const [index, value] of raw.entries()) {
    if (
      value === null ||
      typeof value !== "object" ||
      typeof (value as { id?: unknown }).id !== "string"
    ) {
      continue;
    }
    const item = value as Record<string, unknown>;
    const hash =
      typeof item.kind === "string" && item.payload !== null && typeof item.payload === "object"
        ? await hashPracticeItem({ kind: item.kind, payload: item.payload })
        : undefined;
    previous.push({
      index,
      id: item.id as string,
      retired: item.retired === true,
      inScope: inScope(item, scope),
      hash,
      references: {
        ...(typeof item.tests === "string" ? { tests: item.tests } : {}),
        ...(typeof item.from === "string" ? { from: item.from } : {}),
      },
    });
  }

  const unmatched = previous.filter((item) => item.inScope && !item.retired);
  const kept: string[] = [];
  const added: IdAssignment[] = [];
  const fresh: Record<string, unknown>[] = [];
  const retargeted: RetargetedItem[] = [];
  const referenceUpdates: {
    index: number;
    key: (typeof referenceKeys)[number];
    value: string | undefined;
  }[] = [];
  // Ids already in the file, and those handed out below, are never handed out again.
  const used = new Set(previous.map((item) => item.id));
  for (const item of proposed) {
    const hash = await hashPracticeItem({ kind: item.kind, payload: item.payload });
    const match = unmatched.findIndex((candidate) => candidate.hash === hash);
    const found = match === -1 ? undefined : unmatched[match];
    if (found !== undefined) {
      unmatched.splice(match, 1);
      kept.push(found.id);
      const changed = referenceKeys.filter((key) => found.references[key] !== item[key]);
      if (changed.length > 0) {
        retargeted.push({
          id: found.id,
          from: found.references,
          to: {
            ...(item.tests === undefined ? {} : { tests: item.tests }),
            ...(item.from === undefined ? {} : { from: item.from }),
          },
        });
        for (const key of changed)
          referenceUpdates.push({ index: found.index, key, value: item[key] });
      }
      continue;
    }
    const assigned = reservations.claim("item", item.id, taskId, "item", used);
    used.add(assigned);
    added.push({ namespace: "item", suggested: item.id, assigned });
    fresh.push(cleanItem(item, assigned));
  }

  const retired = unmatched.map((item) => item.id);
  const seq = isSeq(items) ? items : undefined;
  const edits: TextEdit[] = [];
  let editable = previousText !== undefined && seq !== undefined;
  for (const { index, key, value } of referenceUpdates) {
    const node = seq?.items[index];
    const edit =
      isMap(node) && previousText !== undefined
        ? updatePairEdit(
            previousText,
            node,
            key,
            value === undefined ? undefined : stringify(value).trimEnd(),
          )
        : undefined;
    if (edit === undefined) editable = false;
    else edits.push(edit);
  }
  for (const item of unmatched) {
    const node = seq?.items[item.index];
    const edit =
      isMap(node) && previousText !== undefined
        ? updatePairEdit(previousText, node, "retired", "true")
        : undefined;
    if (edit === undefined) {
      editable = false;
    } else {
      edits.push(edit);
    }
  }
  if (fresh.length > 0) {
    const edit =
      previousText !== undefined && seq !== undefined
        ? appendToSeqEdit(previousText, seq, fresh)
        : undefined;
    if (edit === undefined) {
      editable = false;
    } else {
      edits.push(edit);
    }
  }
  let text: string;
  if (editable && previousText !== undefined) {
    text = applyEdits(
      previousText,
      edits.map((edit) => matchYamlLineEndings(previousText, edit)),
    );
  } else {
    for (const { index, key, value } of referenceUpdates) {
      const node = seq?.items[index];
      if (isMap(node)) {
        if (value === undefined) node.delete(key);
        else node.set(key, value);
      }
    }
    for (const item of unmatched) {
      const node = seq?.items[item.index];
      if (isMap(node)) {
        node.set("retired", true);
      }
    }
    for (const item of fresh) {
      seq?.add(doc.createNode(item));
    }
    text = doc.toString({ lineWidth: 0, flowCollectionPadding: false });
  }
  return {
    text,
    kept,
    retired,
    added,
    retargeted,
  };
}
