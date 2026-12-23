import type { BridgeDef, Manifest, NewArgs, SourcePolicy } from "@learn-rig/contract";
import { isMap, isSeq, parseDocument } from "yaml";
import { toContentId } from "../ids/slug.js";

/** Planned sources need this version of the Rig Contract. */
export const PLANNED_SINCE = "1.3.0";

/**
 * Runner-owned manifest fields (FEAT-005 D1): identity, licensing, the learner's own answers,
 * bridges and the source policy. The Designer writes the teaching parts of `rig.yaml`; after
 * every attempt the runner sets these fields itself, so an agent can neither change a rig's
 * identity nor widen its access. Pure: the YAML Document API keeps the agent's comments and
 * key order.
 */

/** The fields the runner sets; an undefined optional field is removed from the agent's file. */
export interface OwnedFields {
  readonly contract: string;
  readonly uuid: string;
  readonly id: string;
  readonly license: string;
  readonly citations: "required" | "optional";
  readonly learner: {
    readonly goal?: string;
    readonly prior?: string;
    readonly time?: string;
  };
  readonly bridges: readonly BridgeDef[];
  readonly sourcePolicy: SourcePolicy;
  readonly ops: Manifest["ops"];
  /** Starting pages (Rig Contract 1.1); undefined or empty = not set. */
  readonly startPages?: readonly string[];
}

/** The contract range a rig declares: the lowest that covers the fields it uses. */
export function contractRangeFor(fields: {
  readonly startPages?: readonly string[];
  readonly research?: boolean;
}): string {
  if (fields.research === true) {
    return `^${PLANNED_SINCE}`;
  }
  return (fields.startPages?.length ?? 0) > 0 ? "^1.1.0" : "^1.0.0";
}

/** `optional` when the policy names no source at all, else `required` (plan §4). */
export function citationModeFor(policy: SourcePolicy): "required" | "optional" {
  const none =
    policy.local.length === 0 && policy.mcp.length === 0 && policy.web.domains.length === 0;
  return none ? "optional" : "required";
}

/** Labels are at most 64 characters. */
const MAX_LABEL = 64;

/** The bridge the interview's "compare with" answer declares. */
export function bridgeFromCompare(compare: NonNullable<NewArgs["compare"]>): BridgeDef {
  const label =
    compare.label ??
    (compare.familiar.length <= MAX_LABEL
      ? compare.familiar
      : `${compare.familiar.slice(0, MAX_LABEL - 1).trimEnd()}…`);
  return {
    id: compare.id ?? toContentId(compare.familiar, "bridge"),
    label,
    familiar: compare.familiar,
  };
}

/** The runner-owned fields of a new rig, from the interview and the injected uuid. */
export function ownedFieldsForNew(args: NewArgs, uuid: string): OwnedFields {
  const { research } = args;
  const sourcePolicy: SourcePolicy = {
    mcp: [...args.sources.mcp],
    local: [...args.sources.local],
    web: { domains: [...args.sources.web.domains], search: !research && args.sources.web.search },
  };
  const { startPages } = args;
  return {
    contract: contractRangeFor({ research, ...(startPages === undefined ? {} : { startPages }) }),
    uuid,
    id: args.id,
    license: args.license,
    // A researched course has sources for every topic, whether or not the learner named any.
    citations: research ? "required" : citationModeFor(sourcePolicy),
    learner: {
      ...(args.goal === undefined ? {} : { goal: args.goal }),
      ...(args.prior === undefined ? {} : { prior: args.prior }),
      ...(args.time === undefined ? {} : { time: args.time }),
    },
    bridges: args.compare === undefined ? [] : [bridgeFromCompare(args.compare)],
    sourcePolicy,
    ops: {},
    ...(startPages === undefined || startPages.length === 0 ? {} : { startPages }),
  };
}

/** The runner-owned fields as committed at HEAD (`revise` keeps every one of them). */
export function ownedFieldsFromHead(manifest: Manifest): OwnedFields {
  const { startPages } = manifest;
  return {
    contract: manifest.contract,
    uuid: manifest.uuid,
    id: manifest.id,
    license: manifest.license,
    citations: manifest.citations,
    learner: {
      ...(manifest.learner.goal === undefined ? {} : { goal: manifest.learner.goal }),
      ...(manifest.learner.prior === undefined ? {} : { prior: manifest.learner.prior }),
      ...(manifest.learner.time === undefined ? {} : { time: manifest.learner.time }),
    },
    bridges: manifest.bridges,
    sourcePolicy: manifest.sourcePolicy,
    ops: manifest.ops,
    ...(startPages === undefined ? {} : { startPages }),
  };
}

/** The result of an edit: the new text, and which agent values were changed or removed. */
export interface FieldEdit {
  readonly text: string;
  /** Dotted field paths whose agent value the runner replaced or removed. */
  readonly overwritten: readonly string[];
}

const TO_STRING = { lineWidth: 0, flowCollectionPadding: false } as const;

/** A canonical form for comparing values (key order matters for none of these fields). */
function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** True when a value is "absent" for an optional field (undefined, empty list or map). */
function isEmpty(value: unknown): boolean {
  if (value === undefined) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.length === 0;
  }
  return value !== null && typeof value === "object" && Object.keys(value).length === 0;
}

/**
 * Sets the runner-owned fields in the agent's `rig.yaml`. Text that does not parse as a YAML
 * mapping is returned unchanged: the loader's diagnostics then go back to the agent.
 */
export function imposeOwnedFields(text: string, owned: OwnedFields): FieldEdit {
  const doc = parseDocument(text, { uniqueKeys: false });
  if (doc.errors.length > 0 || !isMap(doc.contents)) {
    return { text, overwritten: [] };
  }
  const overwritten: string[] = [];
  const set = (path: readonly string[], value: unknown, removeWhenEmpty: boolean) => {
    const current = doc.getIn(path) as unknown;
    const currentJs =
      current !== null && typeof current === "object" && "toJSON" in current
        ? (current as { toJSON(): unknown }).toJSON()
        : current;
    if (removeWhenEmpty && isEmpty(value)) {
      if (doc.hasIn(path)) {
        doc.deleteIn(path);
        overwritten.push(path.join("."));
      }
      return;
    }
    if (currentJs !== undefined && canonical(currentJs) === canonical(value)) {
      return;
    }
    if (currentJs !== undefined) {
      overwritten.push(path.join("."));
    }
    doc.setIn(path, doc.createNode(value, { flow: false }));
  };
  set(["contract"], owned.contract, false);
  set(["uuid"], owned.uuid, false);
  set(["id"], owned.id, false);
  set(["license"], owned.license, false);
  set(["citations"], owned.citations, false);
  if (!isMap(doc.getIn(["learner"], true))) {
    if (doc.has("learner")) {
      overwritten.push("learner");
    }
    doc.set("learner", doc.createNode({}));
  }
  set(["learner", "goal"], owned.learner.goal, true);
  set(["learner", "prior"], owned.learner.prior, true);
  set(["learner", "time"], owned.learner.time, true);
  set(["bridges"], owned.bridges, true);
  set(["sourcePolicy"], owned.sourcePolicy, false);
  set(["ops"], owned.ops, true);
  set(["startPages"], owned.startPages, true);
  const out = doc.toString(TO_STRING);
  return { text: overwritten.length === 0 && out === text ? text : out, overwritten };
}

/**
 * Normalizes a proposed curriculum (FEAT-005): `status: proposed`, no pending change set, and no
 * `retired` or `formerly` entries, because a proposal has no history. Text that does not parse
 * as a YAML mapping is returned unchanged.
 */
export function normalizeProposedCurriculum(text: string): FieldEdit {
  const doc = parseDocument(text, { uniqueKeys: false });
  if (doc.errors.length > 0 || !isMap(doc.contents)) {
    return { text, overwritten: [] };
  }
  const removed: string[] = [];
  let changed = false;
  if (doc.get("status") !== "proposed") {
    if (doc.has("status")) {
      removed.push("status");
      doc.set("status", "proposed");
    } else {
      // A missing status goes first, where the format puts it.
      doc.contents.items.unshift(doc.createPair("status", "proposed"));
    }
    changed = true;
  }
  if (doc.has("pendingChangeSet")) {
    doc.delete("pendingChangeSet");
    removed.push("pendingChangeSet");
  }
  const tracks = doc.get("tracks", true);
  if (isSeq(tracks)) {
    tracks.items.forEach((track, t) => {
      if (!isMap(track)) {
        return;
      }
      if (track.has("retired")) {
        track.delete("retired");
        removed.push(`tracks[${t}].retired`);
      }
      const nodes = track.get("nodes", true);
      if (!isSeq(nodes)) {
        return;
      }
      nodes.items.forEach((node, n) => {
        if (!isMap(node)) {
          return;
        }
        for (const key of ["retired", "formerly"]) {
          if (node.has(key)) {
            node.delete(key);
            removed.push(`tracks[${t}].nodes[${n}].${key}`);
          }
        }
      });
    });
  }
  if (!changed && removed.length === 0) {
    return { text, overwritten: [] };
  }
  return { text: doc.toString(TO_STRING), overwritten: removed };
}
