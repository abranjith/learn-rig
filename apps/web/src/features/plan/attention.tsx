import type { CoursePlan } from "@learn-rig/contract";
import { Button, Card, CardContent, CardHeader, Heading, Text } from "@learn-rig/ui";
import type { ReactNode } from "react";
import { planCopy as copy } from "../../copy/plan.js";
import { showTopic } from "./chapter-list.js";
import { topicId } from "./edits.js";

const SHOWN = 5;

function Group({ items }: { items: readonly { key: string; content: ReactNode }[] }) {
  const list = (part: typeof items) => (
    <ul className="space-y-1">
      {part.map(({ key, content }) => (
        <li key={key}>{content}</li>
      ))}
    </ul>
  );
  if (items.length === 0) return null;
  return (
    <div className="space-y-1">
      {list(items.slice(0, SHOWN))}
      {items.length > SHOWN && (
        <details>
          <summary className="cursor-pointer py-2 text-sm underline">
            {copy.showMore(items.length - SHOWN)}
          </summary>
          {list(items.slice(SHOWN))}
        </details>
      )}
    </div>
  );
}

export interface FindSources {
  readonly disabled: boolean;
  readonly start: () => void;
}
function FindSourcesButton({ disabled, start }: FindSources) {
  return (
    <div className="space-y-1">
      <Button variant="outline" disabled={disabled} onClick={start}>
        {copy.findSources}
      </Button>
      <Text size="sm" tone="muted">
        {copy.findSourcesHint}
      </Text>
    </div>
  );
}

/** What the learner should look at before approving. Not shown when there is nothing. */
export function Attention({
  plan,
  findSources,
  answer,
}: {
  plan: CoursePlan;
  findSources: FindSources;
  answer: { readonly disabled: boolean; readonly start: (question: string) => void };
}) {
  const topics = (reason: CoursePlan["attention"][number]["reason"]) =>
    plan.attention
      .filter((item) => item.reason === reason)
      .map(({ topic, title }) => ({
        key: topic,
        content: (
          <a
            className="inline-block py-1 underline wrap-anywhere"
            href={`#${topicId(topic)}`}
            onClick={(event) => {
              const chapter = plan.chapters.find((c) => c.topics.some(({ id }) => id === topic));
              if (!chapter) return;
              event.preventDefault();
              showTopic(chapter.id, topic);
            }}
          >
            {reason === "no-source" ? copy.noSource(title) : copy.oneSource(title)}
          </a>
        ),
      }));
  const none = topics("no-source");
  const one = topics("one-source");
  const questions = plan.questions.map((question) => ({
    key: question,
    content: (
      <div className="flex flex-wrap items-center gap-x-3">
        <span className="min-w-0 flex-[1_1_15rem] wrap-anywhere">{copy.question(question)}</span>
        <Button
          variant="outline"
          aria-label={`${copy.answer}: ${question}`}
          disabled={answer.disabled}
          onClick={() => answer.start(question)}
        >
          {copy.answer}
        </Button>
      </div>
    ),
  }));
  return (
    <>
      {!plan.researched && plan.size.topics > 0 && (
        <Card className="border border-border">
          <CardHeader>
            <Heading level={2}>{copy.noSources}</Heading>
          </CardHeader>
          <CardContent className="space-y-3">
            <Text>{copy.noSourcesHint}</Text>
            <FindSourcesButton {...findSources} />
          </CardContent>
        </Card>
      )}
      {none.length + questions.length + one.length > 0 && (
        <section
          aria-labelledby="plan-attention"
          className="space-y-3 rounded-xl bg-hl-yellow-soft p-4"
        >
          <Heading level={2} id="plan-attention">
            {copy.attention}
          </Heading>
          <Group items={none} />
          <Group items={questions} />
          <Group items={one} />
          {none.length > 0 && <FindSourcesButton {...findSources} />}
        </section>
      )}
    </>
  );
}
