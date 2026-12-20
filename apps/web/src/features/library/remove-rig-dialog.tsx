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
  IconButton,
  Text,
} from "@learn-rig/ui";
import { useRef, useState } from "react";
import { describeApiError } from "../../api/errors.js";
import { useUnregisterRig } from "../../api/queries.js";
import { homeCopy } from "../../copy/home.js";

export function RemoveRigDialog({ rig }: { rig: RigSummary }) {
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const removal = useUnregisterRig();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton icon="menu" ref={menuButton} label={homeCopy.options(rig.title)} />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            onSelect={() => {
              removal.reset();
              setOpen(true);
            }}
          >
            {homeCopy.removeCourse}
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
            <DialogTitle>{homeCopy.removeCourse}</DialogTitle>
            <DialogDescription>{homeCopy.removeHint(rig.title)}</DialogDescription>
          </DialogHeader>
          {removal.error && <Text role="alert">{describeApiError(removal.error)}</Text>}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={removal.isPending}>
                {homeCopy.cancel}
              </Button>
            </DialogClose>
            <Button
              variant="danger"
              disabled={removal.isPending}
              onClick={() => removal.mutate(rig.uuid, { onSuccess: () => setOpen(false) })}
            >
              {homeCopy.removeCourse}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
