import { addSourceFolderRequestSchema, type NewRigSource } from "@learn-rig/contract";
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
  Icon,
  Input,
  Label,
  Text,
} from "@learn-rig/ui";
import { useId, useState } from "react";
import { describeApiError } from "../../api/errors.js";
import { useAddSourceFolder } from "../../api/queries.js";
import { createCopy } from "../../copy/create.js";
import { folderPath, suggestSourceId } from "./model.js";

const { addSource: copy } = createCopy;

/** Adds a folder of the learner's own to the sources a course can use. */
export function AddSourceDialog({
  sources,
  onAdded,
}: {
  sources: readonly NewRigSource[];
  onAdded: (source: NewRigSource) => void;
}) {
  const id = useId();
  const add = useAddSourceFolder();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  /** Undefined until the learner edits it: it then follows the folder. */
  const [name, setName] = useState<string>();
  const path = folderPath(typed);
  const sourceId = (
    name ??
    suggestSourceId(
      path,
      sources.map((source) => source.id),
    )
  ).trim();
  const input = addSourceFolderRequestSchema.safeParse({ id: sourceId, path });
  const badName =
    sourceId !== "" && !addSourceFolderRequestSchema.shape.id.safeParse(sourceId).success;

  function toggle(next: boolean) {
    if (add.isPending) return;
    setOpen(next);
    add.reset();
    setTyped("");
    setName(undefined);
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
            if (!input.success || add.isPending) return;
            add.mutate(input.data, {
              onSuccess: (source) => {
                onAdded(source);
                setOpen(false);
                setTyped("");
                setName(undefined);
              },
            });
          }}
        >
          <div className="space-y-2">
            <Label htmlFor={`${id}-path`}>{copy.path}</Label>
            <Input
              id={`${id}-path`}
              autoComplete="off"
              spellCheck={false}
              value={typed}
              aria-describedby={`${id}-path-hint`}
              onChange={(event) => {
                setTyped(event.target.value);
                add.reset();
              }}
            />
            <Text id={`${id}-path-hint`} size="sm" tone="muted">
              {copy.pathHint}
            </Text>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-name`}>{copy.name}</Label>
            <Input
              id={`${id}-name`}
              autoComplete="off"
              value={name ?? sourceId}
              aria-invalid={badName}
              aria-describedby={`${id}-name-hint`}
              onChange={(event) => {
                setName(event.target.value);
                add.reset();
              }}
            />
            <Text id={`${id}-name-hint`} size="sm" tone={badName ? "default" : "muted"}>
              {copy.nameHint}
            </Text>
          </div>
          {add.error && <Text role="alert">{describeApiError(add.error)}</Text>}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" type="button" disabled={add.isPending}>
                {copy.cancel}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!input.success || add.isPending}>
              {copy.add}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
