import type { Change, CoursePlan } from "@learn-rig/contract";
import { planCopy as copy } from "../../copy/plan.js";

/** An id as words, for the rare change that names something the plan no longer has. */
const asWords = (id: string) => id.replaceAll("-", " ");

/**
 * One waiting change in the learner's words. `earlier` holds the changes before it in the same
 * set, because a set can add a topic and then move or rename it.
 */
export function changeText(
  change: Change,
  plan: Pick<CoursePlan, "chapters">,
  earlier: readonly Change[] = [],
): string {
  const chapter = (id: string) =>
    plan.chapters.find((item) => item.id === id)?.title ?? asWords(id);
  const topic = (id: string) => {
    let title = plan.chapters.flatMap(({ topics }) => topics).find((item) => item.id === id)?.title;
    let name = id;
    // The newest name first: follow a rename back to the topic it was given to.
    for (const past of earlier.toReversed()) {
      if (past.type === "rename" && past.newId === name) {
        if (past.title !== undefined) return past.title;
        name = past.id;
        title ??= plan.chapters
          .flatMap(({ topics }) => topics)
          .find((item) => item.id === name)?.title;
      } else if (past.type === "add" && past.node.id === name) return past.node.title;
    }
    return title ?? asWords(id);
  };
  switch (change.type) {
    case "add":
      return copy.added(change.node.title, chapter(change.track));
    case "retire":
      return copy.removed(topic(change.id));
    case "rename":
      return change.title === undefined || change.title === topic(change.id)
        ? copy.renamedAddress(topic(change.id))
        : copy.renamed(topic(change.id), change.title);
    case "move":
      return copy.moved(topic(change.id), chapter(change.toTrack));
    case "reorder":
      return copy.reordered(chapter(change.track));
    case "requires":
      return copy.requires(topic(change.id));
  }
}

const MAX_NAMES = 3;
/** "a, b, c and 2 more". */
export function shortList(names: readonly string[]): string {
  const shown = names.slice(0, MAX_NAMES).join(", ");
  return names.length > MAX_NAMES ? copy.andMore(shown, names.length - MAX_NAMES) : shown;
}
