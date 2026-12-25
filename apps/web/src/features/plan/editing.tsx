import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@learn-rig/ui";
import { createContext, useContext } from "react";
import { planCopy as copy } from "../../copy/plan.js";
import type { PlanEditIntent } from "./edits.js";

export interface PlanEditing {
  /** A task runs, or the learner hasn't agreed to a Git folder yet. */
  readonly disabled: boolean;
  readonly edit: (intent: PlanEditIntent) => void;
  readonly askForPage: (topic: { readonly id: string; readonly title: string }) => void;
}

/** Without it, the plan's parts only show the plan. */
export const PlanEditingContext = createContext<PlanEditing | undefined>(undefined);
export const usePlanEditing = () => useContext(PlanEditingContext);

export interface MenuAction {
  readonly label: string;
  readonly run: () => void;
}

/** What the learner can change about one item. Not shown when there is nothing. */
export function ChangeMenu({
  id,
  label,
  actions,
}: {
  id: string;
  label: string;
  actions: readonly MenuAction[];
}) {
  const editing = usePlanEditing();
  if (!editing || actions.length === 0) return null;
  return (
    <div id={id}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" aria-label={label} disabled={editing.disabled}>
            {copy.edit}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {actions.map((action) => (
            <DropdownMenuItem key={action.label} className="min-h-11" onSelect={action.run}>
              {action.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
