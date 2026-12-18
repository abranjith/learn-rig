import type { ReactNode } from "react";
import { Badge } from "../components/badge.tsx";
import { Button } from "../components/button.tsx";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../components/collapsible.tsx";
import { Icon } from "../icons/icon.tsx";
import { JOB_STATUS_STYLE } from "./job-status.tsx";

export interface TaskProgressRow {
  id: string;
  label: string;
  state: "running" | "succeeded" | "failed" | "cancelled" | "skipped";
  attempt: number;
  retries: number;
  detail?: ReactNode;
  commitShort?: string | undefined;
}

const states = {
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
  cancelled: "Cancelled",
  skipped: "Skipped",
};

export function TaskProgressList({ tasks }: { tasks: readonly TaskProgressRow[] }) {
  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {tasks.map((task) => {
        const style =
          task.state === "skipped" ? JOB_STATUS_STYLE.queued : JOB_STATUS_STYLE[task.state];
        return (
          <li key={task.id} className="space-y-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto break-all font-medium">{task.label}</span>
              {task.attempt > 0 && (
                <span className="text-sm text-fg-muted">Attempt {task.attempt}</span>
              )}
              {task.retries > 0 && (
                <span className="text-sm text-fg-muted">
                  {task.retries} {task.retries === 1 ? "retry" : "retries"}
                </span>
              )}
              {task.commitShort && (
                <span className="font-mono text-sm">Commit {task.commitShort}</span>
              )}
              <Badge tone={style.tone}>
                <Icon name={style.icon} size="sm" />
                {states[task.state]}
              </Badge>
            </div>
            {task.detail && (
              <Collapsible>
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="sm" aria-label={`Details for ${task.label}`}>
                    <Icon name="chevron-down" size="sm" /> Details
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="pt-2 text-sm text-fg-muted">
                  {task.detail}
                </CollapsibleContent>
              </Collapsible>
            )}
          </li>
        );
      })}
    </ul>
  );
}
