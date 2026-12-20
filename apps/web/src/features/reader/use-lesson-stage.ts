import { REDUCED_MOTION_QUERY } from "@learn-rig/ui";
import { useEffect, useMemo, useState } from "react";
import { currentStage, type LessonStage, type StageId } from "./lesson-model.js";

/** Only the top half of the viewport counts, so the current stage is where the reader is. */
const READING_ZONE = "0px 0px -50% 0px";

/**
 * Follows the reader through the lesson: each stage's section counts as visible while it is in
 * the top half of the viewport and as reached once it has been seen. Without
 * IntersectionObserver the first stage stays current.
 */
export function useLessonStage(
  stages: readonly LessonStage[],
  reachedByProgress: readonly StageId[] = [],
) {
  const [visible, setVisible] = useState<ReadonlySet<StageId>>(new Set());
  const [seen, setSeen] = useState<ReadonlySet<StageId>>(new Set());
  const anchors = stages.map(({ id, anchor }) => `${id}:${anchor}`).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `anchors` stands for the stages' sections
  useEffect(() => {
    if (typeof IntersectionObserver !== "function") return;
    const byElement = new Map<Element, StageId>();
    for (const { id, anchor } of stages) {
      const element = document.getElementById(anchor);
      if (element) byElement.set(element, id);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const shown: StageId[] = [];
        const hidden: StageId[] = [];
        for (const entry of entries) {
          const id = byElement.get(entry.target);
          if (id) (entry.isIntersecting ? shown : hidden).push(id);
        }
        setVisible((previous) => {
          const next = new Set(previous);
          for (const id of hidden) next.delete(id);
          for (const id of shown) next.add(id);
          return next;
        });
        if (shown.length) setSeen((previous) => new Set([...previous, ...shown]));
      },
      { rootMargin: READING_ZONE },
    );
    for (const element of byElement.keys()) observer.observe(element);
    return () => observer.disconnect();
  }, [anchors]);
  const progress = reachedByProgress.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `progress` stands for reachedByProgress
  return useMemo(
    () => currentStage(stages, visible, new Set([...seen, ...reachedByProgress])),
    [stages, visible, seen, progress],
  );
}

/** Scrolls a stage's section into view and moves focus to its heading. */
export function goToStage(anchor: string, calm: boolean) {
  const section = document.getElementById(anchor);
  if (!section) return;
  const target = section.querySelector<HTMLElement>("h2, h3") ?? section;
  if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  const reduced =
    typeof window.matchMedia === "function" && window.matchMedia(REDUCED_MOTION_QUERY).matches;
  section.scrollIntoView({ behavior: calm || reduced ? "auto" : "smooth", block: "start" });
}
