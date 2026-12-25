import { type RigSummary, registerRigRequestSchema } from "@learn-rig/contract";
import {
  Button,
  Dialog,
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
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import { useRegisterRig } from "../../api/queries.js";
import { homeCopy } from "../../copy/home.js";
import * as paths from "../../routes/paths.js";

export function AddRigDialog({
  onAdded,
  open: controlledOpen,
  onOpenChange,
  primary = true,
  trigger = true,
}: {
  onAdded: (rig: RigSummary & { insideGitRepository?: boolean | undefined }) => void;
  /** Controlled open state, for example from `?add=course`. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The trigger is the page's ink button only when it is the one next step. */
  primary?: boolean;
  /** Without its button, something else on the page opens the dialog. */
  trigger?: boolean;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  /** The folder form instead of the two choices. */
  const [folder, setFolder] = useState(false);
  const [path, setPath] = useState("");
  const folderInput = useRef<HTMLInputElement>(null);
  const folderChoice = useRef<HTMLButtonElement>(null);
  const shown = useRef(folder);
  // The button that was pressed is gone, so focus goes to what replaced it.
  useEffect(() => {
    if (shown.current === folder) return;
    shown.current = folder;
    (folder ? folderInput : folderChoice).current?.focus();
  }, [folder]);
  const opener = useRef<Element | null>(null);
  const id = useId();
  const registration = useRegisterRig();
  const input = registerRigRequestSchema.safeParse({ path: path.trim() });
  const error = registration.error;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (registration.isPending) return;
        setOpen(next);
        registration.reset();
        setPath("");
        setFolder(false);
      }}
    >
      {trigger && (
        <DialogTrigger asChild>
          <Button variant={primary ? "primary" : "outline"}>
            <Icon name="add" size="sm" />
            {homeCopy.addTitle}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        onOpenAutoFocus={() => {
          opener.current = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          if (trigger || !(opener.current instanceof HTMLElement)) return;
          event.preventDefault();
          opener.current.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{homeCopy.addTitle}</DialogTitle>
          <DialogDescription>{folder ? homeCopy.folderHint : homeCopy.addHint}</DialogDescription>
        </DialogHeader>
        {folder ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!input.success || registration.isPending) return;
              registration.mutate(input.data.path, {
                onSuccess: (rig) => {
                  onAdded(rig);
                  setPath("");
                  setFolder(false);
                  setOpen(false);
                },
              });
            }}
          >
            <div className="space-y-2">
              <Label htmlFor={id}>{homeCopy.folderPath}</Label>
              <Input
                id={id}
                ref={folderInput}
                value={path}
                maxLength={4096}
                onChange={(event) => setPath(event.target.value)}
              />
              {error && (
                <div role="alert">
                  <Text>{describeApiError(error)}</Text>
                  {error instanceof ApiError && error.issues.length > 0 && (
                    <ul>
                      {error.issues.map(({ path, message }, index) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: Validation issues are static and may share a field.
                        <li key={`${path}-${index}`}>
                          {path} · {message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                type="button"
                disabled={registration.isPending}
                onClick={() => {
                  registration.reset();
                  setFolder(false);
                }}
              >
                {homeCopy.back}
              </Button>
              <Button disabled={!input.success || registration.isPending} type="submit">
                {homeCopy.addCourse}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <Button asChild className="w-full">
                <Link to={paths.createCourse()} aria-describedby={`${id}-create`}>
                  {homeCopy.createCourse}
                </Link>
              </Button>
              <Text id={`${id}-create`} size="sm" tone="muted">
                {homeCopy.createCourseHint}
              </Text>
            </div>
            <div className="space-y-2">
              <Button
                ref={folderChoice}
                className="w-full"
                variant="outline"
                aria-describedby={`${id}-folder`}
                onClick={() => setFolder(true)}
              >
                {homeCopy.addFolder}
              </Button>
              <Text id={`${id}-folder`} size="sm" tone="muted">
                {homeCopy.addFolderHint}
              </Text>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
