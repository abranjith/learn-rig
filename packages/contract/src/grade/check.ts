import { type Diagnostic, error } from "../diagnostics.js";
import type { ScenarioPayload } from "../kinds/practice-kinds.js";
import {
  type FollowUpAnswers,
  type GradeAgentOutput,
  type GradeResult,
  MAX_GRADE_FOLLOW_UPS,
  MIN_GRADE_FOLLOW_UPS,
} from "../schemas/grade.js";
import { quoteFound } from "./quote.js";
import { rubricPropertyIds } from "./score.js";

/** The file name grade diagnostics carry. */
export const GRADE_FILE = "grade";

export interface CheckGradeInput {
  readonly scenario: ScenarioPayload;
  readonly round: 1 | 2;
  /** The round-1 answer, by section id. */
  readonly sections: Readonly<Record<string, string>>;
  /** Round 2: the round-1 grade. */
  readonly round1?: GradeResult;
  /** Round 2: the follow-up answers. */
  readonly answers?: FollowUpAnswers;
  readonly output: GradeAgentOutput;
}

/** The properties a round judges: all in round 1, the ones round 1 missed in round 2. */
export function openProperties(
  scenario: ScenarioPayload,
  round: 1 | 2,
  round1?: GradeResult,
): string[] {
  const all = rubricPropertyIds(scenario.rubric);
  if (round === 1 || round1 === undefined) {
    return all;
  }
  const met = new Set(
    round1.dimensions.flatMap((d) => d.properties.filter((p) => p.met).map((p) => p.id)),
  );
  return all.filter((id) => !met.has(id));
}

/**
 * The grade gates (FEAT-012 TASK-001). Pure: diagnostics, never exceptions. Messages name the
 * property and where the gate looked, never the quoted text, because diagnostics are logged.
 */
export function checkGrade(input: CheckGradeInput): Diagnostic[] {
  const { scenario, round, sections, round1, answers, output } = input;
  const out: Diagnostic[] = [];
  const add = (code: string, field: string, message: string) =>
    out.push(error(code, GRADE_FILE, field, message));

  const allIds = new Set(rubricPropertyIds(scenario.rubric));
  const open = openProperties(scenario, round, round1);
  const openSet = new Set(open);
  const sectionIds = new Set(scenario.template.map(({ id }) => id));
  const followUpText = new Map<number, string>();
  if (round === 2) {
    for (const answer of answers ?? []) {
      followUpText.set(answer.question, answer.text);
    }
  }

  const judged = new Set<string>();
  for (const [index, property] of output.properties.entries()) {
    const field = `properties[${index}]`;
    if (!allIds.has(property.id)) {
      add("grade.property.unknown", `${field}.id`, `\`${property.id}\` is not a rubric property`);
      continue;
    }
    if (!openSet.has(property.id)) {
      add(
        "grade.property.carried",
        `${field}.id`,
        `\`${property.id}\` was met in round 1; judge only the listed properties`,
      );
      continue;
    }
    if (judged.has(property.id)) {
      add("grade.property.duplicate", `${field}.id`, `\`${property.id}\` is judged twice`);
      continue;
    }
    judged.add(property.id);
    if (property.met && property.evidence.length === 0) {
      add(
        "grade.evidence.missing",
        `${field}.evidence`,
        `\`${property.id}\` is met, so quote the learner's words that meet it`,
      );
    }
    for (const [quoteIndex, evidence] of property.evidence.entries()) {
      const quoteField = `${field}.evidence[${quoteIndex}]`;
      const named =
        (evidence.section === undefined ? 0 : 1) + (evidence.followUp === undefined ? 0 : 1);
      if (named !== 1) {
        add(
          "grade.evidence.target",
          quoteField,
          "name exactly one of `section` or `followUp` for each quote",
        );
        continue;
      }
      let text: string | undefined;
      let where: string;
      if (evidence.section !== undefined) {
        where = `section \`${evidence.section}\``;
        if (!sectionIds.has(evidence.section)) {
          add("grade.evidence.target", `${quoteField}.section`, `${where} is not in the template`);
          continue;
        }
        text = sections[evidence.section] ?? "";
      } else {
        where = `follow-up answer ${evidence.followUp}`;
        if (round === 1) {
          add(
            "grade.evidence.target",
            `${quoteField}.followUp`,
            "round 1 has no follow-up answers; quote an answer section",
          );
          continue;
        }
        text = followUpText.get(evidence.followUp ?? 0);
        if (text === undefined) {
          add("grade.evidence.target", `${quoteField}.followUp`, `there is no ${where}`);
          continue;
        }
      }
      if (!quoteFound(evidence.quote, text)) {
        add(
          "grade.evidence.notFound",
          `${quoteField}.quote`,
          `the quote for \`${property.id}\` is not in ${where}; copy the learner's words exactly (at least 8 characters)`,
        );
      }
    }
  }
  for (const id of open) {
    if (!judged.has(id)) {
      add("grade.property.missing", "properties", `judge the property \`${id}\``);
    }
  }

  for (const [index, gap] of output.gaps.entries()) {
    if (!sectionIds.has(gap.section)) {
      add(
        "grade.gap.section",
        `gaps[${index}].section`,
        `\`${gap.section}\` is not a template section`,
      );
    }
    for (const id of gap.properties) {
      if (!allIds.has(id)) {
        add(
          "grade.gap.property",
          `gaps[${index}].properties`,
          `\`${id}\` is not a rubric property`,
        );
      }
    }
  }

  const count = output.followUps.length;
  if (round === 1 && (count < MIN_GRADE_FOLLOW_UPS || count > MAX_GRADE_FOLLOW_UPS)) {
    add(
      "grade.followUps.count",
      "followUps",
      `round 1 asks ${MIN_GRADE_FOLLOW_UPS} to ${MAX_GRADE_FOLLOW_UPS} follow-up questions, not ${count}`,
    );
  }
  if (round === 2 && count > 0) {
    add("grade.followUps.count", "followUps", "round 2 asks no follow-up questions");
  }
  const missed = new Set(
    output.properties.filter((p) => openSet.has(p.id) && !p.met).map((p) => p.id),
  );
  for (const [index, followUp] of output.followUps.entries()) {
    const field = `followUps[${index}]`;
    const unknown = followUp.properties.filter((id) => !allIds.has(id));
    for (const id of unknown) {
      add("grade.followUps.target", `${field}.properties`, `\`${id}\` is not a rubric property`);
    }
    if (followUp.section !== undefined && !sectionIds.has(followUp.section)) {
      add(
        "grade.followUps.target",
        `${field}.section`,
        `\`${followUp.section}\` is not a template section`,
      );
    }
    if (
      unknown.length === 0 &&
      missed.size > 0 &&
      !followUp.properties.some((id) => missed.has(id))
    ) {
      add(
        "grade.followUps.target",
        `${field}.properties`,
        "each follow-up question must probe at least one missed property",
      );
    }
  }

  if (output.summary.trim() === "") {
    add("grade.summary.empty", "summary", "write the mentor's summary");
  }
  return out;
}
