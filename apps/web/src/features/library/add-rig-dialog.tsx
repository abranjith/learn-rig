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
  Input,
  Label,
  Text,
} from "@learn-rig/ui";
import { useId, useState } from "react";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import { useRegisterRig } from "../../api/queries.js";

export function AddRigDialog({
  onAdded,
}: {
  onAdded: (rig: RigSummary & { insideGitRepository?: boolean | undefined }) => void;
}) {
  const [open, setOpen] = useState(false);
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
        <Button>Add rig from folder</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add rig from folder</DialogTitle>
          <DialogDescription>
            Paste the absolute folder path. Your browser cannot provide it through a folder picker.
          </DialogDescription>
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
            <Label htmlFor={id}>Folder path</Label>
            <Input
              id={id}
              value={path}
              maxLength={4096}
              onChange={(event) => setPath(event.target.value)}
            />
            {error && (
              <div role="alert">
                <Text>
                  {error instanceof ApiError &&
                  ["duplicate_uuid", "invalid_request"].includes(error.code)
                    ? error.message
                    : describeApiError(error)}
                </Text>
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
              Add rig
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
