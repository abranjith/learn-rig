import type { CoursePlan } from "@learn-rig/contract";
import { Heading, Text } from "@learn-rig/ui";
import { buildCopy } from "../../copy/build.js";
import { phaseState } from "../../copy/course.js";
import { planCopy as copy } from "../../copy/plan.js";
import { allowedActions } from "./chapter-list.js";
import { ChangeMenu, usePlanEditing } from "./editing.js";
import { menuId, SECTION } from "./edits.js";

type Part = CoursePlan["parts"][number];

/** How much a part writes. Flashcards need written lessons, so their count can be unknown. */
export function partSize({ unit, done, lessons: total, started }: Part): string | undefined {
  if (total === 0) return undefined;
  switch (unit) {
    case "lesson":
      return started ? copy.partProgress(done, total) : copy.partLessons(total);
    case "challenge":
      return buildCopy.challenges(done, total);
    case "card":
      return buildCopy.flashcards(done, total);
    case "bridge":
      return buildCopy.comparisons(done, total);
  }
}

export function BuildOrder({ plan }: { plan: CoursePlan }) {
  const editing = usePlanEditing();
  if (plan.parts.length === 0) return null;
  return (
    <section aria-labelledby={SECTION.parts} className="space-y-3">
      <Heading level={2} id={SECTION.parts} tabIndex={-1}>
        {copy.buildOrder}
      </Heading>
      <Text tone="muted">{copy.buildOrderHint}</Text>
      <ol className="divide-y divide-border">
        {plan.parts.map((part, index) => {
          const facts = [
            partSize(part),
            // Before approval every part only waits for that.
            plan.status === "approved" ? phaseState[part.state] : undefined,
          ].filter((fact) => fact !== undefined);
          return (
            <li key={part.id} className="flex items-start justify-between gap-2 py-3">
              <div className="min-w-0">
                <span className="font-medium wrap-anywhere">
                  {copy.part(index + 1, part.title)}
                </span>
                {facts.length > 0 && (
                  <Text size="sm" tone="muted">
                    {facts.join(" · ")}
                  </Text>
                )}
              </div>
              <ChangeMenu
                id={menuId("part", part.id)}
                label={copy.changePart(index + 1)}
                actions={allowedActions(plan, editing, [
                  [copy.moveUp, { type: "move-part", part: part.id, by: -1 }],
                  [copy.moveDown, { type: "move-part", part: part.id, by: 1 }],
                  [copy.removePart, { type: "remove-part", part: part.id }],
                ])}
              />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
