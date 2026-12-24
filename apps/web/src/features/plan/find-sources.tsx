import type { OpenWebNamesRequest, ResearchRequest } from "@learn-rig/contract";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Text,
} from "@learn-rig/ui";
import { useRef, useState } from "react";
import { useOpenWebNames } from "../../api/queries.js";
import { planCopy } from "../../copy/plan.js";
import { updateCopy as copy } from "../../copy/update.js";
import { ErrorView } from "../shell/error-view.js";
import { ShareNames, useSharedNames } from "./share-names.js";

export interface FindSources {
  /** The course's UUID. */
  readonly rig: string;
  /** The course has the learner's own sources, so they agree to the names of a search first. */
  readonly isPrivate: boolean;
  readonly disabled: boolean;
  readonly args: ResearchRequest;
  readonly start: (args: ResearchRequest) => void;
}

function NamesForm({ rig, args, start, close }: FindSources & { close: () => void }) {
  const request: OpenWebNamesRequest = { op: "research", args };
  const names = useOpenWebNames(rig, request);
  const shared = useSharedNames(names.data);
  const asking = useRef(false);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (names.data === undefined || asking.current) return;
        asking.current = true;
        void shared.agreement().then((agreement) => {
          close();
          start({ ...args, ...agreement });
        });
      }}
    >
      {names.isError ? (
        <ErrorView error={names.error} retry={() => void names.refetch()} />
      ) : names.data === undefined ? (
        <Text role="status">{copy.loadingNames}</Text>
      ) : (
        <ShareNames shared={shared} />
      )}
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline" type="button">
            {planCopy.cancel}
          </Button>
        </DialogClose>
        <Button type="submit" disabled={names.data === undefined}>
          {planCopy.findSources}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function FindSourcesButton({
  label = planCopy.findSources,
  ...find
}: FindSources & { label?: string }) {
  const [open, setOpen] = useState(false);
  const button = (
    <Button
      variant="outline"
      disabled={find.disabled}
      {...(find.isPrivate ? {} : { onClick: () => find.start(find.args) })}
    >
      {label}
    </Button>
  );
  return (
    <div className="space-y-1">
      {find.isPrivate ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>{button}</DialogTrigger>
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{label}</DialogTitle>
              <DialogDescription>{planCopy.findSourcesHint}</DialogDescription>
            </DialogHeader>
            <NamesForm {...find} close={() => setOpen(false)} />
          </DialogContent>
        </Dialog>
      ) : (
        button
      )}
      <Text size="sm" tone="muted">
        {planCopy.findSourcesHint}
      </Text>
    </div>
  );
}
