import type { NewRigSource } from "@learn-rig/contract";
import {
  Button,
  Callout,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Icon,
  Input,
  Label,
  Text,
} from "@learn-rig/ui";
import { useId, useState } from "react";
import { describeApiError } from "../../api/errors.js";
import { useAddSourceFolder } from "../../api/queries.js";
import { createCopy } from "../../copy/create.js";
import { folderCopy } from "../../copy/folder.js";
import { folderPath, useFolderWindow } from "../folder/use-folder-window.js";
import { sourceIdFor } from "./model.js";

const { addSource: copy } = createCopy;

/**
 * Adds a folder of the learner's own to the sources a course can use. They choose it in the
 * system's folder window, after the warning. Only a computer without that window asks for a path.
 */
export function AddSourceDialog({
  sources,
  onAdded,
}: {
  sources: readonly NewRigSource[];
  onAdded: (source: NewRigSource) => void;
}) {
  const id = useId();
  const folderWindow = useFolderWindow(save);
  const add = useAddSourceFolder();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const noWindow = folderWindow.unavailable;
  const error = folderWindow.error ?? add.error;
  const busy = folderWindow.waiting || add.isPending;

  function toggle(next: boolean) {
    if (add.isPending) return;
    folderWindow.close();
    add.reset();
    setTyped("");
    setOpen(next);
  }

  function save(path: string) {
    const takenIds = sources.map((source) => source.id);
    add.mutate(
      { id: sourceIdFor(path, takenIds), path },
      {
        onSuccess: (source) => {
          setOpen(false);
          setTyped("");
          onAdded(source);
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline">
          <Icon name="add" size="sm" />
          {copy.title}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.hint}</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            // React sends it on to the form around the dialog too.
            event.stopPropagation();
            if (busy) return;
            if (!noWindow) {
              add.reset();
              folderWindow.open();
            } else if (folderPath(typed) !== "") save(folderPath(typed));
          }}
        >
          <div id={`${id}-warning`}>
            <Callout type="warning" title={copy.warningTitle}>
              {copy.warning}
            </Callout>
          </div>
          {noWindow && (
            <div className="space-y-2">
              <Text size="sm">{folderCopy.noWindow}</Text>
              <Label htmlFor={`${id}-path`}>{folderCopy.path}</Label>
              <Input
                id={`${id}-path`}
                autoComplete="off"
                spellCheck={false}
                value={typed}
                onChange={(event) => {
                  setTyped(event.target.value);
                  add.reset();
                }}
              />
            </div>
          )}
          <Text role="status" size="sm" className="empty:hidden">
            {folderWindow.waiting && folderCopy.waiting}
          </Text>
          {error && <Text role="alert">{describeApiError(error)}</Text>}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" type="button" disabled={add.isPending}>
                {copy.cancel}
              </Button>
            </DialogClose>
            <Button
              type="submit"
              aria-describedby={`${id}-warning`}
              disabled={busy || (noWindow && folderPath(typed) === "")}
            >
              {noWindow ? copy.add : copy.choose}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
