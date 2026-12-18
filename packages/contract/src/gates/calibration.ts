import { type Diagnostic, warning } from "../diagnostics.js";
import { rubricPropertyIds } from "../grade/score.js";
import { type ScenarioPayload, scenarioPayloadSchema } from "../kinds/practice-kinds.js";
import type { PracticeItem, Rig } from "../model.js";
import { CALIBRATION_DIR } from "../schemas/calibration.js";
import type { Gate } from "./context.js";

/** Every scenario item of a rig by id, with its payload when it is valid. */
export function scenarioItems(
  rig: Rig,
): Map<string, { item: PracticeItem; payload: ScenarioPayload | undefined }> {
  const out = new Map<string, { item: PracticeItem; payload: ScenarioPayload | undefined }>();
  for (const content of rig.content.values()) {
    for (const item of content.practice) {
      if (item.kind !== "scenario" || out.has(item.id)) continue;
      const parsed = scenarioPayloadSchema.safeParse(item.payload);
      out.set(item.id, { item, payload: parsed.success ? parsed.data : undefined });
    }
  }
  return out;
}

/**
 * Checks `calibration/*.yaml` against the scenarios they grade (FEAT-012 D9). Warnings only: a
 * bad calibration file never blocks learning. `rig grade --calibrate` treats them as errors.
 */
export const calibrationGate: Gate = (rig) => {
  const out: Diagnostic[] = [];
  if (rig.calibration.length === 0) return out;
  const scenarios = scenarioItems(rig);
  const practiceIds = new Set(
    [...rig.content.values()].flatMap((content) => content.practice.map(({ id }) => id)),
  );
  for (const file of rig.calibration) {
    const at = (path: (string | number)[]) => rig.locate(file.file, path);
    const add = (code: string, path: (string | number)[], field: string, message: string) =>
      out.push(warning(code, file.file, field, message, at(path)));
    if (file.file !== `${CALIBRATION_DIR}/${file.scenario}.yaml`) {
      add(
        "calibration.file.name",
        ["scenario"],
        "scenario",
        `name this file ${CALIBRATION_DIR}/${file.scenario}.yaml`,
      );
    }
    const found = scenarios.get(file.scenario);
    if (found === undefined) {
      add(
        "calibration.scenario.unknown",
        ["scenario"],
        "scenario",
        practiceIds.has(file.scenario)
          ? `\`${file.scenario}\` is not a scenario item`
          : `there is no scenario \`${file.scenario}\``,
      );
      continue;
    }
    if (found.item.retired) {
      add(
        "calibration.scenario.retired",
        ["scenario"],
        "scenario",
        `the scenario \`${file.scenario}\` is retired`,
      );
    }
    const payload = found.payload;
    if (payload === undefined) continue;
    const sectionIds = payload.template.map(({ id }) => id);
    const propertyIds = new Set(rubricPropertyIds(payload.rubric));
    const caseIds = new Set<string>();
    for (const [index, entry] of file.cases.entries()) {
      const base = `cases[${index}]`;
      if (caseIds.has(entry.id)) {
        add(
          "calibration.case.duplicate",
          ["cases", index, "id"],
          `${base}.id`,
          `the case id \`${entry.id}\` is used twice`,
        );
      }
      caseIds.add(entry.id);
      const keys = Object.keys(entry.answer);
      const missing = sectionIds.filter((id) => !keys.includes(id));
      const extra = keys.filter((id) => !sectionIds.includes(id));
      if (missing.length > 0 || extra.length > 0) {
        add(
          "calibration.answer.sections",
          ["cases", index, "answer"],
          `${base}.answer`,
          `the answer must have exactly the template's sections (${sectionIds.join(", ")})${missing.length > 0 ? `; missing ${missing.join(", ")}` : ""}${extra.length > 0 ? `; unknown ${extra.join(", ")}` : ""}`,
        );
      }
      for (const [metIndex, id] of entry.met.entries()) {
        if (!propertyIds.has(id)) {
          add(
            "calibration.met.unknown",
            ["cases", index, "met", metIndex],
            `${base}.met[${metIndex}]`,
            `\`${id}\` is not a rubric property of \`${file.scenario}\``,
          );
        }
      }
    }
  }
  return out;
};
