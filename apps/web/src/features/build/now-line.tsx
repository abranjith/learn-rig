import {
  type BuildProgress,
  parseWorkScope,
  type RigDetail,
  type WorkNow,
} from "@learn-rig/contract";
import { Text } from "@learn-rig/ui";
import { useEffect, useRef, useState } from "react";
import { buildCopy, depthLabel, taskLabel } from "../../copy/index.js";

export type NowState = NonNullable<BuildProgress["now"]>;

/** A new text shows at most this often, so the line doesn't flicker. */
export const NOW_LINE_INTERVAL = 2000;

/** The topic title and the course's own depth label for a scope, when the course has them. */
export function scopeNames(scope: string, course: RigDetail | undefined) {
  const { node, level } = parseWorkScope(scope);
  if (node === undefined || course?.availability !== "available") return undefined;
  const topic = course.curriculum.tracks
    .flatMap(({ nodes }) => nodes)
    .find(({ id }) => id === node);
  if (!topic) return undefined;
  return {
    topic: topic.title,
    depth: level && depthLabel(course.manifest.levels, Number(level.slice(1))),
  };
}

/** The title of the chapter a scope stands for: the search for its sources is one task. */
export function chapterTitle(scope: string, course: RigDetail | undefined): string | undefined {
  const id = /^track:(.+)$/.exec(scope)?.[1];
  if (id === undefined || course?.availability !== "available") return undefined;
  return course.curriculum.tracks.find((chapter) => chapter.id === id)?.title;
}

/** The scope as the learner knows it: "Subnets (Overview)", or its text when nothing matches. */
export function scopeLabel(scope: string, course: RigDetail | undefined): string {
  const chapter = chapterTitle(scope, course);
  if (chapter !== undefined) return chapter;
  const names = scopeNames(scope, course);
  return taskLabel(scope, names?.topic, names?.depth);
}

export function nowFromWork(now: WorkNow, course: RigDetail | undefined): NowState {
  const { action, scope, site = null, others } = now;
  const names = scopeNames(scope, course);
  return {
    action,
    topic: names?.topic ?? taskLabel(scope),
    depth: names?.depth ?? null,
    site,
    others,
  };
}

export function nowText({ action, topic, depth, site, others }: NowState): string {
  if (topic === null) return buildCopy.betweenParts;
  const text = buildCopy.now[action](
    taskLabel(topic, topic, depth ?? undefined),
    site ?? undefined,
  );
  return others > 0 ? buildCopy.more(text, others) : text;
}

/** Follows a text, changing at most once every `interval` milliseconds. */
function useSteadyText(text: string, interval: number) {
  const [shown, setShown] = useState(text);
  const changedAt = useRef(Date.now());
  useEffect(() => {
    if (text === shown) return;
    const change = () => {
      changedAt.current = Date.now();
      setShown(text);
    };
    const wait = changedAt.current + interval - Date.now();
    if (wait <= 0) {
      change();
      return;
    }
    const timer = window.setTimeout(change, wait);
    return () => window.clearTimeout(timer);
  }, [text, shown, interval]);
  return shown;
}

/**
 * One line on what is happening now; null is the time between two parts. Not a live region on
 * purpose: a screen reader must not hear every step.
 */
export function NowLine({ now }: { now: NowState | null }) {
  return <SteadyLine text={now ? nowText(now) : buildCopy.betweenParts} />;
}

/** A line of status that changes calmly. */
export function SteadyLine({ text: latest }: { text: string }) {
  const text = useSteadyText(latest, NOW_LINE_INTERVAL);
  return (
    <Text size="sm" tone="muted" className="break-words" data-testid="now-line">
      {text}
    </Text>
  );
}
