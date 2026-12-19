import { type Diagnostic, type DocPath, error, formatPath, warning } from "../diagnostics.js";
import { levelIndex } from "../ids.js";
import type { ChoicePayload, ScenarioPayload } from "../kinds/practice-kinds.js";
import type { PracticeItem, Rig } from "../model.js";
import type { PracticeRole } from "../schemas/practice.js";
import { type Gate, indexNodes, layerAt } from "./context.js";

/** Fewest active follow-up questions per layer, so a layer can reach `checked` (decision D8). */
export const MIN_FOLLOW_UPS = 2;

const KIND_FOR_ROLE: Record<PracticeRole, string> = {
  follow_up: "choice",
  flashcard: "flashcard",
  scenario: "scenario",
};

/** A key of the item, or a path inside it such as `["payload", "options", 1, "id"]`. */
type ItemKey = string | DocPath;

function itemPath(item: PracticeItem, key?: ItemKey): DocPath {
  if (key === undefined) {
    return ["items", item.index];
  }
  return ["items", item.index, ...(typeof key === "string" ? [key] : key)];
}

function field(item: PracticeItem, key?: ItemKey): string {
  return formatPath(itemPath(item, key));
}

function line(rig: Rig, item: PracticeItem, key?: ItemKey): number | undefined {
  return rig.locate(item.file, itemPath(item, key));
}

function checkScenarioIds(
  payload: ScenarioPayload,
  err: (code: string, key: ItemKey, message: string) => void,
): void {
  const duplicate = (seen: Set<string>, id: string, key: DocPath) => {
    if (seen.has(id))
      err("scenario.id.duplicate", key, `scenario id \`${id}\` is used twice in this list`);
    seen.add(id);
  };
  const sections = new Set<string>();
  const dimensions = new Set<string>();
  const properties = new Set<string>();
  for (const [index, section] of payload.template.entries()) {
    duplicate(sections, section.id, ["payload", "template", index, "id"]);
  }
  for (const [index, dimension] of payload.rubric.dimensions.entries()) {
    const path = ["payload", "rubric", "dimensions", index];
    duplicate(dimensions, dimension.id, [...path, "id"]);
    for (const [propertyIndex, property] of dimension.properties.entries()) {
      duplicate(properties, property.id, [...path, "properties", propertyIndex, "id"]);
    }
  }
}

/** Practice items: roles fit kinds, questions test real beats, pools are big enough, ids unique. */
export const practiceGate: Gate = (rig) => {
  const out: Diagnostic[] = [];
  const nodes = indexNodes(rig.curriculum);
  const declaredBridges = new Set(rig.manifest.bridges.map((bridge) => bridge.id));
  const itemIds = new Map<string, PracticeItem>();

  for (const content of rig.content.values()) {
    const info = nodes.get(content.folder);
    for (const item of content.practice) {
      const err = (code: string, key: ItemKey | undefined, message: string) =>
        out.push(error(code, item.file, field(item, key), message, line(rig, item, key)));

      const owner = itemIds.get(item.id);
      if (owner !== undefined) {
        err(
          "id.duplicate",
          "id",
          `practice item id \`${item.id}\` is already used in ${owner.file} (retired ids stay reserved)`,
        );
      } else {
        itemIds.set(item.id, item);
      }

      const expectedKind = KIND_FOR_ROLE[item.role];
      if (item.kind !== expectedKind) {
        err(
          "practice.role.kind",
          "kind",
          `a \`${item.role}\` item must be of kind \`${expectedKind}\``,
        );
      }
      if (item.bridge !== undefined && item.role !== "follow_up") {
        err("practice.bridge.role", "bridge", "only follow-up questions can be bridge-specific");
      }
      if (item.from !== undefined && item.role !== "flashcard") {
        err("practice.from.role", "from", "only flashcards can name a cheat-sheet row in `from`");
      }
      if (item.role !== "follow_up" && item.tests !== undefined) {
        err("practice.tests.role", "tests", "only follow-up questions name a tested beat");
      }

      if (item.role === "follow_up") {
        const level = item.level === undefined ? undefined : levelIndex(item.level);
        if (level === undefined || item.tests === undefined) {
          err(
            "practice.followup.fields",
            item.level === undefined ? "level" : "tests",
            "a follow-up question needs a `level` and the beat it `tests`",
          );
        }
        const layer = level === undefined ? undefined : layerAt(content, level);
        if (!item.retired && level !== undefined && layer === undefined) {
          err(
            "practice.followup.layer",
            "level",
            `there is no ${item.level} layer for node \`${content.folder}\``,
          );
        }
        // A tombstone keeps its historical target even when a lesson or overlay changes.
        if (!item.retired && item.bridge !== undefined) {
          const overlay = content.overlays.find((entry) => entry.bridge === item.bridge);
          if (!declaredBridges.has(item.bridge)) {
            err(
              "practice.bridge.undeclared",
              "bridge",
              `bridge \`${item.bridge}\` is not declared in rig.yaml`,
            );
          } else if (overlay === undefined) {
            err(
              "practice.bridge.overlay",
              "bridge",
              `node \`${content.folder}\` has no \`${item.bridge}\` overlay`,
            );
          } else if (
            item.tests !== undefined &&
            !overlay.mappings.some((mapping) => mapping.rows.some((row) => row.id === item.tests))
          ) {
            err(
              "practice.bridge.tests",
              "tests",
              `a bridge question tests a mapping row of its overlay; \`${item.tests}\` is not one`,
            );
          }
        } else if (!item.retired && layer !== undefined && item.tests !== undefined) {
          if (!layer.beats.some((beat) => beat.id === item.tests)) {
            err(
              "practice.tests.unknown",
              "tests",
              `beat \`${item.tests}\` is not in ${layer.file}`,
            );
          }
        }
      }

      if (!item.retired && item.role === "flashcard" && item.from !== undefined) {
        const found = content.layers.some((layer) =>
          layer.cheatsheets.some((sheet) => sheet.rows.some((row) => row.id === item.from)),
        );
        if (!found) {
          err(
            "flashcard.from.unknown",
            "from",
            `no cheat-sheet row \`${item.from}\` in node \`${content.folder}\``,
          );
        }
      }

      if (item.kind === "choice" && item.payloadValid) {
        const payload = item.payload as ChoicePayload;
        const options = new Set<string>();
        for (const [index, option] of payload.options.entries()) {
          if (options.has(option.id)) {
            err(
              "choice.option.duplicate",
              ["payload", "options", index, "id"],
              `option id \`${option.id}\` is used twice`,
            );
          }
          options.add(option.id);
        }
        for (const [index, answer] of payload.answer.entries()) {
          if (!options.has(answer)) {
            err(
              "choice.answer.unknown",
              ["payload", "answer", index],
              `answer \`${answer}\` is not one of the options`,
            );
          }
        }
      }

      if (item.role === "scenario") {
        if (info !== undefined && info.node.role !== "boss") {
          err("scenario.node", "role", "scenarios belong on a track's boss node");
        }
        if (item.kind === "scenario" && item.payloadValid) {
          const payload = item.payload as ScenarioPayload;
          checkScenarioIds(payload, err);
          const total = payload.rubric.dimensions.reduce(
            (sum, dimension) => sum + dimension.properties.reduce((s, p) => s + p.points, 0),
            0,
          );
          if (payload.rubric.passPoints > total) {
            err(
              "scenario.rubric.pass",
              ["payload", "rubric", "passPoints"],
              `passPoints (${payload.rubric.passPoints}) exceeds the rubric total (${total})`,
            );
          }
        }
      }
    }
  }

  // Check aliases only after collecting every item id, including retired ids and later files.
  const aliasOwner = new Map<string, string>();
  for (const item of itemIds.values()) {
    for (const [index, old] of item.formerly.entries()) {
      const owner = aliasOwner.get(old);
      let message: string;
      if (itemIds.has(old)) {
        message = `\`${old}\` is still a practice item id and cannot also be a former id`;
      } else if (owner !== undefined && owner !== item.id) {
        message = `former id \`${old}\` is already claimed by \`${owner}\``;
      } else {
        aliasOwner.set(old, item.id);
        continue;
      }
      const key = ["formerly", index];
      out.push(
        error("id.alias.conflict", item.file, field(item, key), message, line(rig, item, key)),
      );
    }
  }

  // Pool size per authored layer, and scenarios per boss.
  for (const content of rig.content.values()) {
    const info = nodes.get(content.folder);
    if (info === undefined || info.retired || info.node.role === "boss") {
      continue;
    }
    for (const layer of content.layers) {
      const pool = content.practice.filter(
        (item) =>
          item.role === "follow_up" &&
          !item.retired &&
          item.bridge === undefined &&
          item.level !== undefined &&
          levelIndex(item.level) === layer.level,
      );
      if (pool.length < MIN_FOLLOW_UPS) {
        out.push(
          error(
            "layer.followups.missing",
            layer.file,
            "followUps",
            `each layer needs at least ${MIN_FOLLOW_UPS} active follow-up questions in practice.yaml; this one has ${pool.length}`,
          ),
        );
      }
    }
  }
  for (const track of rig.curriculum?.tracks ?? []) {
    if (track.retired) {
      continue;
    }
    const authored = track.nodes.some((node) => (rig.content.get(node.id)?.layers.length ?? 0) > 0);
    for (const node of track.nodes) {
      if (node.role !== "boss" || node.retired || !authored) {
        continue;
      }
      const scenarios = (rig.content.get(node.id)?.practice ?? []).filter(
        (item) => item.role === "scenario" && !item.retired,
      );
      if (scenarios.length === 0) {
        const nodeInfo = nodes.get(node.id);
        out.push(
          warning(
            "boss.scenarios.missing",
            "curriculum.yaml",
            nodeInfo === undefined
              ? node.id
              : `tracks[${nodeInfo.trackIndex}].nodes[${nodeInfo.nodeIndex}]`,
            `boss node \`${node.id}\` has no scenarios yet`,
            nodeInfo === undefined
              ? undefined
              : rig.locate("curriculum.yaml", [
                  "tracks",
                  nodeInfo.trackIndex,
                  "nodes",
                  nodeInfo.nodeIndex,
                ]),
          ),
        );
      }
    }
  }
  return out;
};
