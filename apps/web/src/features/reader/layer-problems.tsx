import type { LayerResponse } from "@learn-rig/contract";
import { Callout } from "@learn-rig/ui";
import { lessonCopy } from "../../copy/lesson.js";

export function LayerProblems({ problems }: { problems: LayerResponse["problems"] }) {
  if (!problems.length) return null;
  return (
    <details className="space-y-2">
      <summary className="cursor-pointer">
        {lessonCopy.problemsInThisLesson}
        {problems.length})
      </summary>
      <Callout type="warning">
        <ul className="list-disc pl-5">
          {problems.map((problem, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: Diagnostics are static and can repeat.
            <li key={`${problem.code}-${index}`}>
              {problem.field} · {problem.message}
            </li>
          ))}
        </ul>
      </Callout>
    </details>
  );
}
