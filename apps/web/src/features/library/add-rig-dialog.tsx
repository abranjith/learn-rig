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
import { useId, useState } from "react";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import { useRegisterRig } from "../../api/queries.js";
import { homeCopy } from "../../copy/home.js";

export function AddRigDialog({
  onAdded,
  open: controlledOpen,
  onOpenChange,
  primary = true,
}: {
  onAdded: (rig: RigSummary & { insideGitRepository?: boolean | undefined }) => void;
  /** Controlled open state, for example from `?add=course`. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The trigger is the page's ink button only when it is the one next step. */
  primary?: boolean;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const [path, setPath] = useState("");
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
      }}
    >
      <DialogTrigger asChild>
        <Button variant={primary ? "primary" : "outline"}>
          <Icon name="add" size="sm" />
          {homeCopy.addTitle}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{homeCopy.addTitle}</DialogTitle>
          <DialogDescription>{homeCopy.folderHint}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!input.success || registration.isPending) return;
            registration.mutate(input.data.path, {
              onSuccess: (rig) => {
                onAdded(rig);
                setPath("");
                setOpen(false);
              },
            });
          }}
        >
          <div className="space-y-2">
            <Label htmlFor={id}>{homeCopy.folderPath}</Label>
            <Input
              id={id}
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
            <Button disabled={!input.success || registration.isPending} type="submit">
              {homeCopy.addCourse}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
