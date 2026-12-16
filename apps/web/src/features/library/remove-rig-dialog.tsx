import type { RigSummary } from "@learn-rig/contract";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Text,
} from "@learn-rig/ui";
import { useRef, useState } from "react";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import { useUnregisterRig } from "../../api/queries.js";

export function RemoveRigDialog({ rig }: { rig: RigSummary }) {
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const removal = useUnregisterRig();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" ref={menuButton} aria-label={`Options for ${rig.title}`}>
            Options
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            onSelect={() => {
              removal.reset();
              setOpen(true);
            }}
          >
            Remove from library
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!removal.isPending) setOpen(next);
        }}
      >
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            menuButton.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Remove {rig.title} from the library?</DialogTitle>
            <DialogDescription>
              The files stay where they are and your learner history is kept.
            </DialogDescription>
          </DialogHeader>
          {removal.error && (
            <Text role="alert">
              {removal.error instanceof ApiError && removal.error.code === "not_registered"
                ? removal.error.message
                : describeApiError(removal.error)}
            </Text>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={removal.isPending}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant="danger"
              disabled={removal.isPending}
              onClick={() => removal.mutate(rig.uuid, { onSuccess: () => setOpen(false) })}
            >
              Remove from library
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
