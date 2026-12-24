import {
  type CoursePlan,
  type CourseUpdate,
  MAX_PLANNED_SOURCES,
  type UpdateChapter,
  type UpdateTopic,
} from "@learn-rig/contract";
import {
  Button,
  ChangeGroup,
  ChangeItem,
  ChangeList,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Heading,
  Text,
} from "@learn-rig/ui";
import type { ReactNode } from "react";
import { sourcesFor } from "../../copy/lesson.js";
import { planCopy } from "../../copy/plan.js";
import { updateCopy as copy } from "../../copy/update.js";
import { depthLabels } from "./chapter-list.js";
import { usePlanEditing } from "./editing.js";
import { addPageId, SECTION } from "./edits.js";
import { type FindSources, FindSourcesButton } from "./find-sources.js";
import { LeftOut } from "./left-out.js";
import { PlannedSource } from "./planned-source.js";
import { shortList } from "./short-list.js";
import { Block, Row } from "./sites.js";

type Levels = Pick<CoursePlan, "levels">;

function RemoveNew({ id, title }: { id: string; title: string }) {
  const editing = usePlanEditing();
  return (
    <Button
      variant="ghost"
      aria-label={copy.removeNew(title)}
      disabled={!editing || editing.disabled}
      onClick={() => editing?.edit({ type: "remove-new", id })}
    >
      {planCopy.remove}
    </Button>
  );
}

function AddPage({ topic, id }: { topic: { id: string; title: string }; id?: string }) {
  const editing = usePlanEditing();
  return (
    <Button
      {...(id === undefined ? {} : { id })}
      variant="outline"
      aria-label={planCopy.addPageFor(topic.title)}
      disabled={!editing || editing.disabled}
      onClick={() => editing?.askForPage(topic)}
    >
      {planCopy.addPage}
    </Button>
  );
}

/** What happens to a topic, besides its status. */
function topicDetail(topic: UpdateTopic, plan: Levels): string {
  const { status, from = "", requires } = topic;
  const depths = depthLabels(plan, topic.levels).join(", ");
  return [
    ...(status === "renamed" ? [copy.was(from)] : []),
    ...(status === "moved" ? [copy.from(from)] : []),
    ...(status === "changed"
      ? [requires.length === 0 ? copy.buildsOnNothing : copy.buildsOn(requires.join(", "))]
      : []),
    ...(depths === "" ? [] : [copy.adds(depths)]),
  ].join(" · ");
}

/** Every new chapter keeps its overview, its challenge and one topic between them. */
const removable = ({ status, topics }: UpdateChapter, topic: UpdateTopic) =>
  topic.status === "new" &&
  (status !== "new" ||
    (topic.role === "concept" && topics.filter(({ role }) => role === "concept").length > 1));

function Topic({
  topic,
  plan,
  canRemove,
}: {
  topic: UpdateTopic;
  plan: Levels;
  canRemove: boolean;
}) {
  const { id, title, summary, status, planned, levels } = topic;
  // Only topics with new lessons need sources.
  const writes = levels.length > 0;
  const canAdd = writes && planned.length < MAX_PLANNED_SOURCES;
  return (
    <ChangeItem
      title={title}
      status={{ tone: status, label: copy.status[status] }}
      detail={
        <>
          {summary && status === "new" && <span className="block">{summary}</span>}
          {topicDetail(topic, plan)}
        </>
      }
    >
      {planned.length > 0 && (
        <ul aria-label={sourcesFor(title)} className="space-y-3 border-l border-border pl-3">
          {planned.map((source) => (
            <li key={source.id}>
              <PlannedSource source={source} topic={id} />
            </li>
          ))}
        </ul>
      )}
      {(canAdd || canRemove) && (
        <div className="flex flex-wrap gap-2">
          {canAdd && <AddPage topic={{ id, title }} id={addPageId(id)} />}
          {canRemove && <RemoveNew id={id} title={title} />}
        </div>
      )}
    </ChangeItem>
  );
}

function Chapters({ update, plan }: { update: CourseUpdate; plan: Levels }) {
  const { chapters } = update;
  if (chapters.length === 0) return null;
  const removes = chapters.some(({ topics }) => topics.some(({ status }) => status === "removed"));
  return (
    <>
      <ChangeList label={copy.changes}>
        {chapters.map((chapter) => {
          const { id, title, status, topics, reordered, deeper, summary } = chapter;
          const facts = [
            ...(status === "new" && summary ? [summary] : []),
            ...(status === "changed" && deeper.length > 0
              ? [copy.adds(depthLabels(plan, deeper).join(", "))]
              : []),
            ...(reordered ? [copy.reordered] : []),
          ];
          return (
            <ChangeGroup
              key={id}
              title={title}
              status={{ tone: status, label: copy.status[status] }}
              count={copy.topics(topics.length)}
              summary={facts.length === 0 ? undefined : facts.join(" · ")}
              actions={status === "new" && <RemoveNew id={id} title={title} />}
            >
              {topics.map((topic) => (
                <Topic
                  key={`${topic.id}-${topic.status}`}
                  topic={topic}
                  plan={plan}
                  canRemove={removable(chapter, topic)}
                />
              ))}
            </ChangeGroup>
          );
        })}
      </ChangeList>
      {removes && (
        <Text size="sm" tone="muted">
          {copy.removedHint}
        </Text>
      )}
    </>
  );
}

/** Chapters whose search found nothing for any of the topics that need it. */
function chaptersWithout({ chapters, attention }: CourseUpdate): UpdateChapterNames {
  const missing = new Set(
    attention.filter(({ kind }) => kind === "no-source").map(({ node }) => node),
  );
  const without = chapters.filter(({ topics }) => {
    const writes = topics.filter(({ levels }) => levels.length > 0);
    return missing.size > 0 && writes.length > 1 && writes.every(({ id }) => missing.has(id));
  });
  return {
    titles: without.map(({ title }) => title),
    topics: new Set(without.flatMap(({ topics }) => topics.map(({ id }) => id))),
  };
}
interface UpdateChapterNames {
  readonly titles: readonly string[];
  readonly topics: ReadonlySet<string>;
}

function UpdateAttention({
  update,
  findSources,
}: {
  update: CourseUpdate;
  findSources: FindSources;
}) {
  const { attention } = update;
  if (attention.length === 0) return null;
  const canRemove = new Set(
    update.chapters.flatMap((chapter) =>
      chapter.topics.filter((topic) => removable(chapter, topic)).map(({ id }) => id),
    ),
  );
  const { titles, topics } = chaptersWithout(update);
  const none = attention.some(({ kind }) => kind === "no-source");
  return (
    <section
      aria-labelledby="update-attention"
      className="space-y-3 rounded-xl bg-hl-yellow-soft p-4"
    >
      <Heading level={3} id="update-attention">
        {planCopy.attention}
      </Heading>
      {titles.length > 0 && <Text>{copy.noSourcesYet(titles.join(", "))}</Text>}
      <ul className="space-y-2">
        {attention
          .filter(({ node }) => !topics.has(node))
          .map(({ kind, node, title }) => (
            <li key={node} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-[1_1_15rem] wrap-anywhere">
                {kind === "no-source" ? copy.noSource(title) : copy.oneSource(title)}
              </span>
              <AddPage topic={{ id: node, title }} />
              {kind === "no-source" && canRemove.has(node) && <RemoveNew id={node} title={title} />}
            </li>
          ))}
      </ul>
      {none && <FindSourcesButton {...findSources} label={copy.findAgain} />}
    </section>
  );
}

/** The changes that wait for an approved course, in the order a learner decides about them. */
export function UpdateView({
  update,
  plan,
  findSources,
  requests,
}: {
  update: CourseUpdate;
  plan: CoursePlan;
  findSources: FindSources;
  /** What lessons asked for, which comes right after what needs attention. */
  requests?: ReactNode;
}) {
  const { size, sites, parts, problems, note } = update;
  return (
    <section aria-labelledby={SECTION.changes} className="space-y-4">
      <div className="space-y-2">
        <Heading level={2} id={SECTION.changes} tabIndex={-1}>
          {copy.heading}
        </Heading>
        <Text>{copy.intro}</Text>
        <Text tone="muted" className="wrap-anywhere">
          {copy.asked(note)}
        </Text>
      </div>
      {problems.length > 0 ? (
        <>
          <Text role="alert">{copy.stale}</Text>
          {requests}
        </>
      ) : (
        <>
          <Text>{copy.size(size.topics, size.lessons, size.challenges, parts.length)}</Text>
          {update.openWebChange && <Text>{copy.webNotice}</Text>}
          <UpdateAttention update={update} findSources={findSources} />
          {requests}
          <Chapters update={update} plan={plan} />
          <LeftOut items={update.leftOut} />
          {sites.length > 0 && (
            <div className="space-y-1">
              <Heading level={3}>{copy.sites}</Heading>
              <Text size="sm" tone="muted">
                {copy.sitesHint}
              </Text>
              <ul className="divide-y divide-border">
                {sites.map(({ host, topics }) => (
                  <Row key={host} name={host} actions={<Block site={host} />}>
                    <Text size="sm" tone="muted">
                      {copy.siteTopics(topics)}
                    </Text>
                  </Row>
                ))}
              </ul>
            </div>
          )}
          {parts.length > 0 && (
            <div className="space-y-1">
              <Heading level={3}>{copy.parts}</Heading>
              <ol className="divide-y divide-border">
                {parts.map((part) => (
                  <Row key={part.id} name={part.title}>
                    <Text size="sm" tone="muted">
                      {[
                        shortList(part.chapters),
                        ...(part.total > 0 ? [copy.partSize(part.total, part.unit)] : []),
                      ].join(" · ")}
                    </Text>
                  </Row>
                ))}
              </ol>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Asks once more, because the sources that were found can't be brought back. */
export function DiscardChanges({ disabled, start }: { disabled: boolean; start: () => void }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" disabled={disabled}>
          {copy.discard}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.discardTitle}</DialogTitle>
          <DialogDescription>{copy.discardHint}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{copy.keepReviewing}</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button onClick={start}>{copy.discard}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
