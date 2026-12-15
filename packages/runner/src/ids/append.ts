import { isMap, isSeq, parseDocument, stringify } from "yaml";
import { cleanItem, type ProposedPracticeItem } from "./reconcile.js";
import type { IdAssignment, IdReservations } from "./reserve.js";
import { appendToSeqEdit, applyEdits, matchYamlLineEndings } from "./yaml-text.js";

/** Appends runner-owned items without rewriting previous YAML entries. */
export function appendPracticeItems(
  previous: string | undefined,
  items: readonly ProposedPracticeItem[],
  reservations: IdReservations,
  taskId: string,
): { text: string; added: IdAssignment[] } {
  const added: IdAssignment[] = [];
  const used = new Set<string>();
  const doc =
    previous === undefined ? undefined : parseDocument(previous, { keepSourceTokens: true });
  const seq = doc?.get("items", true);
  if (isSeq(seq)) {
    for (const item of seq.items) {
      const id = isMap(item) ? item.get("id") : undefined;
      if (typeof id === "string") used.add(id);
    }
  }
  const fresh = items.map((item) => {
    const assigned = reservations.claim("item", item.id, taskId, "item", used);
    used.add(assigned);
    added.push({ namespace: "item", suggested: item.id, assigned });
    return cleanItem(item, assigned);
  });
  if (previous === undefined) return { text: stringify({ items: fresh }), added };
  if (fresh.length === 0) return { text: previous, added };
  const edit = isSeq(seq) ? appendToSeqEdit(previous, seq, fresh) : undefined;
  if (edit === undefined)
    throw new Error("the previous practice.yaml must contain an items sequence");
  return { text: applyEdits(previous, [matchYamlLineEndings(previous, edit)]), added };
}
