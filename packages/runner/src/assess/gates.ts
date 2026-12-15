import {
  cardRowKey,
  type Diagnostic,
  error,
  normalizeText,
  type Rig,
  type ScenarioPayload,
} from "@learn-rig/contract";
import type { CardsTask, ScenariosTask } from "./plan.js";

export function newPractice(rig: Rig, head: Rig | undefined, node: string) {
  const ids = new Set(head?.content.get(node)?.practice.map(({ id }) => id));
  return rig.content.get(node)?.practice.filter(({ id }) => !ids.has(id)) ?? [];
}

export function normalizedAnswer(text: string): string {
  return normalizeText(text).trim().replace(/\s+/gu, " ").toLowerCase();
}

export function scenariosGates(rig: Rig, head: Rig | undefined, task: ScenariosTask): Diagnostic[] {
  const file = `nodes/${task.node}/practice.yaml`;
  const items = newPractice(rig, head, task.node);
  const titles = new Set(
    head?.content
      .get(task.node)
      ?.practice.filter(({ role }) => role === "scenario")
      .map(({ payload }) => normalizedAnswer(String(payload.title))),
  );
  const diagnostics: Diagnostic[] = [];
  if (items.length !== task.add) {
    diagnostics.push(
      error(
        "assess.scenarios.count",
        file,
        "items",
        `expected ${task.add} new scenarios, got ${items.length}`,
      ),
    );
  }
  for (const { index, payload, payloadValid } of items) {
    if (!payloadValid) continue;
    const scenario = payload as ScenarioPayload;
    const title = normalizedAnswer(scenario.title);
    const field = `items[${index}].payload`;
    if (titles.has(title)) {
      diagnostics.push(
        error(
          "assess.scenario.duplicate",
          file,
          `${field}.title`,
          "write a scenario with a distinct title",
        ),
      );
    }
    titles.add(title);
    const { dimensions, passPoints } = scenario.rubric;
    const properties = dimensions.flatMap(({ properties }) => properties);
    const total = properties.reduce((sum, { points }) => sum + points, 0);
    if (
      dimensions.length < 2 ||
      properties.length < 4 ||
      passPoints < Math.ceil(total / 2) ||
      passPoints >= total
    ) {
      diagnostics.push(
        error(
          "assess.scenario.rubric",
          file,
          `${field}.rubric`,
          "use at least two dimensions and four properties, with passing points from half the total (rounded up) to below the total",
        ),
      );
    }
  }
  return diagnostics;
}

export function cardsGates(rig: Rig, head: Rig | undefined, task: CardsTask): Diagnostic[] {
  const file = `nodes/${task.node}/practice.yaml`;
  const rows = new Map(task.rows.map(({ id, level }) => [cardRowKey(id, level), { id, level }]));
  const covered = new Set<string>();
  const diagnostics: Diagnostic[] = [];
  for (const { index, from, level, payload } of newPractice(rig, head, task.node)) {
    const field = `items[${index}]`;
    const row = from === undefined ? undefined : cardRowKey(from, level);
    if (row === undefined || !rows.has(row)) {
      diagnostics.push(
        error("assess.card.from", file, `${field}.from`, "name a row supplied for this task"),
      );
    } else {
      if (covered.has(row))
        diagnostics.push(
          error("assess.card.duplicate", file, `${field}.from`, `write only one card for ${from}`),
        );
      covered.add(row);
    }
    const front = normalizedAnswer(String(payload.front));
    const back = normalizedAnswer(String(payload.back));
    if (front.includes(back)) {
      diagnostics.push(
        error(
          "assess.card.leak",
          file,
          `${field}.payload.front`,
          "keep the answer off the front of the card",
        ),
      );
    }
  }
  const missing = [...rows]
    .filter(([key]) => !covered.has(key))
    .map(([, row]) => `${row.id} (${row.level})`);
  if (missing.length > 0) {
    diagnostics.push(
      error("assess.cards.missing", file, "items", `write a card for ${missing.join(", ")}`),
    );
  }
  return diagnostics;
}
