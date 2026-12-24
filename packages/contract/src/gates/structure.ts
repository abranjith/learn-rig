import { type Diagnostic, error, warning } from "../diagnostics.js";
import { CURRICULUM_FILE } from "../version.js";
import { type Gate, indexNodes } from "./context.js";

const FILE = CURRICULUM_FILE;

/** Curriculum invariants: unique ids, one overview and one boss per track, sound prerequisites. */
export const structureGate: Gate = (rig) => {
  const curriculum = rig.curriculum;
  if (curriculum === undefined) {
    return [];
  }
  const out: Diagnostic[] = [];
  const at = (path: (string | number)[]) => rig.locate(FILE, path);

  const trackIds = new Set<string>();
  for (const [t, track] of curriculum.tracks.entries()) {
    if (trackIds.has(track.id)) {
      out.push(
        error(
          "id.duplicate",
          FILE,
          `tracks[${t}].id`,
          `track id \`${track.id}\` is used twice`,
          at(["tracks", t, "id"]),
        ),
      );
    }
    trackIds.add(track.id);
  }

  const nodeIds = new Set<string>();
  for (const [t, track] of curriculum.tracks.entries()) {
    for (const [n, node] of track.nodes.entries()) {
      if (nodeIds.has(node.id)) {
        out.push(
          error(
            "id.duplicate",
            FILE,
            `tracks[${t}].nodes[${n}].id`,
            `node id \`${node.id}\` is used twice (retired ids stay reserved)`,
            at(["tracks", t, "nodes", n, "id"]),
          ),
        );
      }
      nodeIds.add(node.id);
    }
  }

  const nodes = indexNodes(curriculum);

  for (const [t, track] of curriculum.tracks.entries()) {
    if (track.retired) {
      continue;
    }
    const active = track.nodes.filter((node) => !node.retired);
    for (const role of ["overview", "boss"] as const) {
      const count = active.filter((node) => node.role === role).length;
      if (count !== 1) {
        out.push(
          error(
            `track.${role}.count`,
            FILE,
            `tracks[${t}]`,
            `track \`${track.id}\` needs exactly one active ${role} node; it has ${count}`,
            at(["tracks", t]),
          ),
        );
      }
    }
  }

  // Prerequisites.
  for (const [t, track] of curriculum.tracks.entries()) {
    for (const [n, node] of track.nodes.entries()) {
      for (const [r, required] of node.requires.entries()) {
        const field = `tracks[${t}].nodes[${n}].requires[${r}]`;
        const line = at(["tracks", t, "nodes", n, "requires", r]);
        const target = nodes.get(required);
        if (required === node.id) {
          out.push(
            error(
              "node.requires.self",
              FILE,
              field,
              `node \`${node.id}\` cannot require itself`,
              line,
            ),
          );
        } else if (target === undefined) {
          out.push(
            error(
              "node.requires.unknown",
              FILE,
              field,
              `unknown prerequisite \`${required}\``,
              line,
            ),
          );
        } else if (target.retired && !node.retired) {
          out.push(
            warning(
              "node.requires.retired",
              FILE,
              field,
              `prerequisite \`${required}\` is retired`,
              line,
            ),
          );
        }
      }
    }
  }
  for (const cycle of findCycles(nodes)) {
    const first = nodes.get(cycle[0] ?? "");
    out.push(
      error(
        "node.requires.cycle",
        FILE,
        first === undefined
          ? "tracks"
          : `tracks[${first.trackIndex}].nodes[${first.nodeIndex}].requires`,
        `prerequisites form a cycle: ${[...cycle, cycle[0]].join(" → ")}`,
        first === undefined
          ? undefined
          : at(["tracks", first.trackIndex, "nodes", first.nodeIndex, "requires"]),
      ),
    );
  }

  // Aliases.
  const aliasOwner = new Map<string, string>();
  for (const [t, track] of curriculum.tracks.entries()) {
    for (const [n, node] of track.nodes.entries()) {
      for (const [f, old] of node.formerly.entries()) {
        const field = `tracks[${t}].nodes[${n}].formerly[${f}]`;
        const line = at(["tracks", t, "nodes", n, "formerly", f]);
        if (nodeIds.has(old)) {
          out.push(
            error(
              "id.alias.conflict",
              FILE,
              field,
              `\`${old}\` is still a node id; it cannot also be a former id`,
              line,
            ),
          );
        } else if (aliasOwner.has(old) && aliasOwner.get(old) !== node.id) {
          out.push(
            error(
              "id.alias.conflict",
              FILE,
              field,
              `former id \`${old}\` is already claimed by \`${aliasOwner.get(old)}\``,
              line,
            ),
          );
        }
        aliasOwner.set(old, node.id);
      }
    }
  }

  // Node folders that match no node.
  for (const folder of rig.content.keys()) {
    if (!nodes.has(folder)) {
      out.push(
        error(
          "node.folder.orphan",
          `nodes/${folder}`,
          "(folder)",
          `no node \`${folder}\` in ${FILE}; a renamed node's folder must take its new id (the old id goes in \`formerly\`)`,
        ),
      );
    }
  }

  // Change set.
  const changeSet = curriculum.pendingChangeSet;
  if (changeSet !== undefined) {
    if (curriculum.status !== "approved") {
      out.push(
        error(
          "changeSet.not-approved",
          FILE,
          "pendingChangeSet",
          "a change set applies only to an approved curriculum; edit a proposed curriculum directly",
          at(["pendingChangeSet"]),
        ),
      );
    }
    // A change may name ids that earlier changes in the set introduced (FEAT-005 D5).
    const introduced = new Set<string>();
    const chapters = new Set(trackIds);
    const known = (id: string) => nodes.has(id) || chapters.has(id) || introduced.has(id);
    for (const [c, change] of changeSet.changes.entries()) {
      const refs: [string, string][] = [];
      /** References that must name a chapter, not a topic. */
      const chapterRefs: [string, string][] = [];
      switch (change.type) {
        case "add":
          refs.push(["track", change.track]);
          if (change.after !== undefined) {
            refs.push(["after", change.after]);
          }
          for (const [r, required] of change.node.requires.entries()) {
            refs.push([`node.requires[${r}]`, required]);
          }
          break;
        case "retire":
        case "rename":
          refs.push(["id", change.id]);
          break;
        case "move":
          refs.push(["id", change.id], ["toTrack", change.toTrack]);
          if (change.after !== undefined) {
            refs.push(["after", change.after]);
          }
          break;
        case "reorder":
          refs.push(["track", change.track]);
          for (const [o, id] of change.order.entries()) {
            refs.push([`order[${o}]`, id]);
          }
          break;
        case "requires":
          refs.push(["id", change.id]);
          for (const [r, required] of change.requires.entries()) {
            refs.push([`requires[${r}]`, required]);
          }
          break;
        case "add-track":
          if (change.afterTrack !== undefined) {
            chapterRefs.push(["afterTrack", change.afterTrack]);
          }
          // Its topics may need each other, in any order.
          for (const node of change.track.nodes) {
            introduced.add(node.id);
          }
          for (const [n, node] of change.track.nodes.entries()) {
            for (const [r, required] of node.requires.entries()) {
              refs.push([`track.nodes[${n}].requires[${r}]`, required]);
            }
          }
          break;
        case "add-phase":
          for (const [t, track] of (change.phase.args.tracks ?? []).entries()) {
            chapterRefs.push([`phase.args.tracks[${t}]`, track]);
          }
          break;
      }
      const unknown = [
        ...refs.filter(([, id]) => !known(id)),
        ...chapterRefs.filter(([, id]) => !chapters.has(id)),
      ];
      for (const [key, id] of unknown) {
        out.push(
          error(
            "changeSet.ref.unknown",
            FILE,
            `pendingChangeSet.changes[${c}].${key}`,
            `the change refers to unknown id \`${id}\``,
            at(["pendingChangeSet", "changes", c]),
          ),
        );
      }
      if (change.type === "add") {
        introduced.add(change.node.id);
      } else if (change.type === "rename") {
        introduced.add(change.newId);
      } else if (change.type === "add-track") {
        chapters.add(change.track.id);
      }
    }
  }
  return out;
};

/** Finds prerequisite cycles (each reported once, starting from its smallest id). */
function findCycles(
  nodes: ReadonlyMap<string, { node: { requires: readonly string[] } }>,
): string[][] {
  const state = new Map<string, "visiting" | "done">();
  const cycles: string[][] = [];
  const seen = new Set<string>();
  const stack: string[] = [];
  const visit = (id: string) => {
    state.set(id, "visiting");
    stack.push(id);
    for (const next of nodes.get(id)?.node.requires ?? []) {
      if (!nodes.has(next) || next === id) {
        continue;
      }
      if (state.get(next) === "visiting") {
        const cycle = stack.slice(stack.indexOf(next));
        const min = [...cycle].sort()[0] ?? next;
        const start = cycle.indexOf(min);
        const rotated = [...cycle.slice(start), ...cycle.slice(0, start)];
        const key = rotated.join(">");
        if (!seen.has(key)) {
          seen.add(key);
          cycles.push(rotated);
        }
      } else if (state.get(next) === undefined) {
        visit(next);
      }
    }
    stack.pop();
    state.set(id, "done");
  };
  for (const id of [...nodes.keys()].sort()) {
    if (state.get(id) === undefined) {
      visit(id);
    }
  }
  return cycles;
}
