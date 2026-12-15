import { appendPracticeItems } from "../ids/append.js";
import type { ProposedPracticeItem } from "../ids/reconcile.js";
import type { OpContext, StagingResult, TaskOutput } from "../ops/types.js";

export async function appendTaskPractice(
  ctx: OpContext,
  staging: StagingResult,
  file: string,
  items: readonly ProposedPracticeItem[],
  message: string,
): Promise<TaskOutput> {
  const { text, added } = appendPracticeItems(
    await ctx.readHead(file),
    items,
    staging.reservations,
    staging.taskId,
  );
  return {
    writes: { [file]: text },
    practiceIds: { kept: [], retired: [], added },
    message,
    notes: [message, `${file}: ${added.map(({ assigned }) => assigned).join(", ")}`],
  };
}
