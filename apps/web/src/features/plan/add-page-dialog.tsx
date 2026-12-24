import { startPageSchema } from "@learn-rig/contract";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Text,
} from "@learn-rig/ui";
import { useId, useState } from "react";
import { planCopy as copy } from "../../copy/plan.js";
import { addPageId, menuId } from "./edits.js";

export function AddPageDialog({
  topic,
  onClose,
  onAdd,
}: {
  topic: { readonly id: string; readonly title: string };
  onClose: () => void;
  onAdd: (url: string) => void;
}) {
  const [address, setAddress] = useState("");
  const [invalid, setInvalid] = useState(false);
  const id = useId();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const menu = document.getElementById(menuId("topic", topic.id));
          const opener = document.getElementById(addPageId(topic.id));
          (opener ?? menu?.querySelector("button"))?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">{copy.addPageFor(topic.title)}</DialogTitle>
          <DialogDescription>{copy.pageHint}</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            const url = startPageSchema.safeParse(address.trim());
            if (url.success) onAdd(url.data);
            else setInvalid(true);
          }}
        >
          <Label htmlFor={id}>{copy.pageAddress}</Label>
          <Input
            id={id}
            type="url"
            inputMode="url"
            autoComplete="off"
            value={address}
            aria-invalid={invalid}
            aria-describedby={invalid ? `${id}-problem` : undefined}
            onChange={(event) => {
              setAddress(event.target.value);
              setInvalid(false);
            }}
          />
          {invalid && (
            <Text id={`${id}-problem`} role="alert" size="sm">
              {copy.pageInvalid}
            </Text>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" type="button">
                {copy.cancel}
              </Button>
            </DialogClose>
            <Button type="submit">{copy.addPageButton}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
