import type { RigDetail } from "@learn-rig/contract";
import {
  Button,
  Callout,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@learn-rig/ui";

export function ProblemsPanel({
  problems,
  alwaysOpen = false,
}: {
  problems: RigDetail["problems"];
  alwaysOpen?: boolean;
}) {
  const count = problems.errors + problems.warnings;
  if (!count && !problems.sample.length) return null;
  const sample = (
    <ul className="list-disc space-y-2 pl-5">
      {problems.sample.map((problem, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: Diagnostics are static and can repeat.
        <li key={`${problem.file}-${problem.code}-${index}`}>
          <code>
            {problem.file}
            {problem.line ? `:${problem.line}` : ""}
          </code>{" "}
          · {problem.field} · {problem.message}
        </li>
      ))}
    </ul>
  );
  const title = `${count} ${count === 1 ? "problem" : "problems"} in this rig's files`;
  if (alwaysOpen)
    return (
      <Callout type="warning" title={title}>
        {sample}
      </Callout>
    );
  return (
    <Collapsible className="space-y-3">
      <CollapsibleTrigger asChild>
        <Button variant="outline">{title}</Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <Callout type="warning">{sample}</Callout>
      </CollapsibleContent>
    </Collapsible>
  );
}
