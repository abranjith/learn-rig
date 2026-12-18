import {
  type FollowUpAnswers,
  type GradeResult,
  openProperties,
  type Rig,
  type ScenarioPayload,
} from "@learn-rig/contract";

/** Learner text cannot close its own answer fence: marker characters are broken up. */
export function escapeAnswer(text: string): string {
  return text.replace(/<<</g, "< < <").replace(/>>>/g, "> > >");
}

function fence(attribute: string, text: string): string {
  return `<<<ANSWER ${attribute}>>>\n${escapeAnswer(text)}\n<<<END ANSWER>>>`;
}

export interface GradePromptInput {
  readonly rig: Rig;
  readonly scenarioId: string;
  readonly scenario: ScenarioPayload;
  readonly round: 1 | 2;
  readonly sections: Readonly<Record<string, string>>;
  readonly round1?: GradeResult;
  readonly answers?: FollowUpAnswers;
}

/** The prompt of one grading round (FEAT-012 TASK-003). Domain-neutral: every word is rig data. */
export function gradePrompt(input: GradePromptInput): string {
  const { rig, scenario, round, sections, round1, answers } = input;
  const manifest = rig.manifest;
  const open = openProperties(scenario, round, round1);
  const parts: string[] = [
    `# ${manifest.title}`,
    `Learner: ${manifest.learner.persona}`,
    `You are ${manifest.mentor.name}. Voice: ${manifest.mentor.voice}`,
    `Boss: ${manifest.boss.flavor}${manifest.boss.noun === undefined ? "" : ` (each one is a ${manifest.boss.noun})`}`,
    `## Scenario \`${input.scenarioId}\`: ${scenario.title}\n\n${scenario.prompt}`,
    `## Answer template\n${scenario.template
      .map((section) => `- \`${section.id}\` ${section.label}: ${section.guidance}`)
      .join("\n")}`,
    `## Rubric (pass mark: ${scenario.rubric.passPoints} points)\n${scenario.rubric.dimensions
      .map(
        (dimension) =>
          `- ${dimension.label} (\`${dimension.id}\`)\n${dimension.properties
            .map((p) => `  - \`${p.id}\` (${p.points} points): ${p.text}`)
            .join("\n")}`,
      )
      .join("\n")}`,
    `## Reference: one valid answer (never quote it)\n${scenario.reference}`,
    `## The learner's answer\n${scenario.template
      .map((section) => fence(`section="${section.id}"`, sections[section.id] ?? ""))
      .join("\n\n")}`,
  ];
  if (round === 2 && round1 !== undefined) {
    const properties = round1.dimensions.flatMap((d) => d.properties);
    parts.push(
      `## Round 1\nMet: ${
        properties
          .filter((p) => p.met)
          .map((p) => `\`${p.id}\``)
          .join(", ") || "none"
      }\nMissed: ${
        properties
          .filter((p) => !p.met)
          .map((p) => `\`${p.id}\``)
          .join(", ") || "none"
      }`,
      `## Follow-up questions and the learner's answers\n${round1.followUps
        .map((followUp) => {
          const answer = answers?.find((a) => a.question === followUp.n)?.text ?? "";
          return `${followUp.n}. ${followUp.question}\n${fence(`followUp="${followUp.n}"`, answer)}`;
        })
        .join("\n\n")}`,
    );
  }
  parts.push(
    round === 1
      ? `## Your task\nThis is round 1. Judge every property: ${open.map((id) => `\`${id}\``).join(", ")}. Then write the gaps, the summary and 2–3 follow-up questions.`
      : `## Your task\nThis is the follow-up round. Judge only these properties: ${open.map((id) => `\`${id}\``).join(", ")}. Quote the original sections or the follow-up answers. Write the gaps and the summary; ask no more questions.`,
  );
  return parts.join("\n\n");
}
