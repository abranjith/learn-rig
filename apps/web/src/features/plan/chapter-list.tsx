import type { CoursePlan } from "@learn-rig/contract";
import { AppendixSection, Heading, Text } from "@learn-rig/ui";
import { challengeTitle } from "../../copy/course.js";
import { sourcesFor } from "../../copy/lesson.js";
import { planCopy as copy } from "../../copy/plan.js";
import { ChangeMenu, type MenuAction, type PlanEditing, usePlanEditing } from "./editing.js";
import { chapterId, editBlocked, menuId, type PlanEditIntent, SECTION, topicId } from "./edits.js";
import { PlannedSource } from "./planned-source.js";

type Chapter = CoursePlan["chapters"][number];
type Topic = Chapter["topics"][number];

export const depthLabels = (plan: Pick<CoursePlan, "levels">, depths: readonly string[]) =>
  depths.map((depth) => plan.levels.find(({ id }) => id === depth)?.label ?? "").filter(Boolean);

/** Opens the topic's chapter and moves focus to the topic. */
export function showTopic(chapter: string, topic: string) {
  const section = document.getElementById(chapterId(chapter));
  if (section instanceof HTMLDetailsElement) section.open = true;
  const target = document.getElementById(topicId(topic));
  target?.focus({ preventScroll: true });
  target?.scrollIntoView?.({ block: "start" });
}

/** Keeps the actions the plan allows, each with the edit it asks for. */
export function allowedActions(
  plan: CoursePlan,
  editing: PlanEditing | undefined,
  candidates: readonly (readonly [string, PlanEditIntent])[],
): MenuAction[] {
  return candidates
    .filter(([, intent]) => editBlocked(intent, plan) === undefined)
    .map(([label, intent]) => ({ label, run: () => editing?.edit(intent) }));
}

function TopicItem({ plan, topic }: { plan: CoursePlan; topic: Topic }) {
  const editing = usePlanEditing();
  const title = topic.role === "boss" ? challengeTitle(topic.title) : topic.title;
  const depths = depthLabels(plan, topic.depths);
  const canAddPage =
    editBlocked({ type: "add-page", topic: topic.id, url: "" }, plan) === undefined;
  const actions: MenuAction[] = [
    ...allowedActions(plan, editing, [
      [copy.moveUp, { type: "move-topic", topic: topic.id, by: -1 }],
      [copy.moveDown, { type: "move-topic", topic: topic.id, by: 1 }],
    ]),
    ...(canAddPage ? [{ label: copy.addPage, run: () => editing?.askForPage(topic) }] : []),
    ...allowedActions(plan, editing, [
      [copy.removeTopic, { type: "remove-topic", topic: topic.id }],
    ]),
  ];
  return (
    <li id={topicId(topic.id)} tabIndex={-1} className="space-y-2 py-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <Heading level={4} className="wrap-anywhere">
            {title}
          </Heading>
          {topic.summary && <Text>{topic.summary}</Text>}
          <Text size="sm" tone="muted">
            {depths.length > 0 ? copy.depths(depths.join(", ")) : copy.noLesson}
          </Text>
        </div>
        <ChangeMenu
          id={menuId("topic", topic.id)}
          label={copy.change(topic.title)}
          actions={actions}
        />
      </div>
      {topic.sources.length > 0 && (
        <ul aria-label={sourcesFor(topic.title)} className="space-y-3 border-l border-border pl-3">
          {topic.sources.map((source) => (
            <li key={source.id}>
              <PlannedSource source={source} topic={topic.id} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function ChapterList({ plan }: { plan: CoursePlan }) {
  const editing = usePlanEditing();
  const actionsFor = ({ id, depths }: Chapter) =>
    allowedActions(plan, editing, [
      [copy.moveUp, { type: "move-chapter", chapter: id, by: -1 }],
      [copy.moveDown, { type: "move-chapter", chapter: id, by: 1 }],
      ...depths.map(
        (level) =>
          [
            copy.leaveOut(depthLabels(plan, [level])[0] ?? ""),
            { type: "drop-depth", chapter: id, level },
          ] as const,
      ),
      [copy.removeChapter, { type: "remove-chapter", chapter: id }],
    ]);
  return (
    <section aria-labelledby={SECTION.chapters} className="space-y-3">
      <Heading level={2} id={SECTION.chapters} tabIndex={-1}>
        {copy.chapters}
      </Heading>
      {plan.size.topics === 0 ? (
        <Text>{copy.noTopics}</Text>
      ) : (
        <ul className="space-y-3">
          {plan.chapters.map((chapter) => (
            <li key={chapter.id} className="flex items-start gap-1">
              <div className="min-w-0 flex-1">
                <AppendixSection
                  id={chapterId(chapter.id)}
                  icon="list"
                  tone="neutral"
                  title={chapter.title}
                  hint={copy.chapterHint(
                    chapter.topics.length,
                    depthLabels(plan, chapter.depths).join(", "),
                  )}
                >
                  <ul className="divide-y divide-border">
                    {chapter.topics.map((topic) => (
                      <TopicItem key={topic.id} plan={plan} topic={topic} />
                    ))}
                  </ul>
                </AppendixSection>
              </div>
              <ChangeMenu
                id={menuId("chapter", chapter.id)}
                label={copy.change(chapter.title)}
                actions={actionsFor(chapter)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
