import type { PlanEdit } from "../ops/args.js";

/** An address as it travels on a command line: without quotes, spaces or letters a shell could change. */
export const encodedAddress = (url: string) => (URL.canParse(url) ? new URL(url).href : url);

/** The flag of `rig plan edit` for an edit, and its value. Every edit has exactly one. */
export function planEditFlag(edit: PlanEdit): readonly [flag: string, value: string] {
  switch (edit.type) {
    case "remove-topic":
      return [edit.type, edit.topic];
    case "remove-chapter":
      return [edit.type, edit.chapter];
    case "order-topics":
      return [edit.type, `${edit.chapter}=${edit.topics.join(",")}`];
    case "order-chapters":
      return [edit.type, edit.chapters.join(",")];
    case "drop-depth":
      return [edit.type, `${edit.chapter}=${edit.level}`];
    case "order-parts":
      return [edit.type, edit.parts.join(",")];
    case "remove-part":
      return [edit.type, edit.part];
    case "block-site":
    case "allow-site":
      return [edit.type, edit.site];
    case "add-page":
    case "remove-page":
      return [edit.type, `${edit.topic}=${encodedAddress(edit.url)}`];
  }
}
