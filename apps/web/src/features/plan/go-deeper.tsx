import type { Job, OpenWebNamesRequest } from "@learn-rig/contract";
import {
  Button,
  Checkbox,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
} from "@learn-rig/ui";
import { type ReactElement, useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ApiError } from "../../api/client.js";
import { useOpenWebNames, useStartJob } from "../../api/queries.js";
import { choose } from "../../copy/activity.js";
import { depthLabel } from "../../copy/depth.js";
import { planCopy } from "../../copy/plan.js";
import { updateCopy as copy } from "../../copy/update.js";
import * as paths from "../../routes/paths.js";
import { openDepths } from "../course/depth-plan.js";
import type { AvailableRig } from "../course/types.js";
import { ErrorView } from "../shell/error-view.js";
import { refusedCodes } from "./failure.js";
import { useSharedNames, WebChoice } from "./share-names.js";

export interface DeeperPreset {
  readonly chapters: readonly string[];
  readonly level?: string | undefined;
}

/** The dialog's title and form, for a dialog that is open already. */
export function GoDeeperContent({
  rig,
  preset,
  close,
}: {
  rig: AvailableRig;
  preset: DeeperPreset;
  close: () => void;
}) {
  const id = useId();
  const navigate = useNavigate();
  const start = useStartJob();
  const asking = useRef(false);
  const [chosen, setChosen] = useState(preset.chapters);
  const [picked, setPicked] = useState(preset.level);
  const [web, setWeb] = useState(true);
  const { levels } = rig.manifest;
  const chapters = rig.curriculum.tracks
    .filter(({ retired }) => !retired)
    .map(({ id, title }) => ({ id, title, open: openDepths(rig, id) }));
  const selected = chapters.filter((chapter) => chosen.includes(chapter.id));
  // Only what every chosen chapter can still get; each one's next depth comes first.
  const depths = levels
    .map(({ id }, index) => ({ id, label: depthLabel(levels, index) }))
    .filter((level) => selected.every(({ open }) => open.includes(level.id)));
  const level = depths.find(({ id }) => id === picked) ?? depths[0];
  const tracks = selected.map(({ id }) => id);
  const ready = tracks.length > 0 && level !== undefined;
  const deepen = { tracks, ...(level === undefined ? {} : { to: level.id }) };
  const request: OpenWebNamesRequest | undefined =
    ready && web ? { op: "revise", args: { deepen } } : undefined;
  const names = useOpenWebNames(rig.uuid, request);
  const shared = useSharedNames(web ? names.data : undefined);
  const waits = request !== undefined && names.data === undefined;

  async function submit() {
    if (!ready || waits || asking.current) return;
    asking.current = true;
    try {
      const args = { deepen, ...(web ? await shared.agreement() : { noResearch: true }) };
      const job: Job = await start.mutateAsync({ op: "revise", rig: rig.uuid, args });
      close();
      void navigate(paths.coursePlan(rig.uuid, { job: job.id }));
    } catch (error) {
      // The mutation shows it. Names that changed are listed again.
      if (error instanceof ApiError && error.code === "names_changed") void names.refetch();
    } finally {
      asking.current = false;
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{copy.goDeeper}</DialogTitle>
        <DialogDescription>{copy.deeperHint}</DialogDescription>
      </DialogHeader>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void submit();
        }}
      >
        <fieldset className="space-y-2 rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-medium">{copy.chapters}</legend>
          {chapters.map(({ id: chapter, title, open }) => (
            <div key={chapter}>
              <div className="flex items-start gap-2">
                <Checkbox
                  id={`${id}-${chapter}`}
                  checked={chosen.includes(chapter)}
                  disabled={open.length === 0}
                  aria-describedby={open.length === 0 ? `${id}-${chapter}-hint` : undefined}
                  onCheckedChange={(checked) => {
                    start.reset();
                    setChosen(
                      checked === true
                        ? [...chosen, chapter]
                        : chosen.filter((item) => item !== chapter),
                    );
                  }}
                />
                <Label htmlFor={`${id}-${chapter}`} className="leading-snug wrap-anywhere">
                  {title}
                </Label>
              </div>
              {open.length === 0 && (
                <Text id={`${id}-${chapter}-hint`} size="sm" tone="muted">
                  {copy.noDeeper(title)}
                </Text>
              )}
            </div>
          ))}
        </fieldset>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-depth`}>{copy.depth}</Label>
          <Select
            value={level?.id ?? ""}
            onValueChange={(next) => {
              start.reset();
              setPicked(next);
            }}
          >
            <SelectTrigger id={`${id}-depth`} className="w-full">
              <SelectValue placeholder={choose(copy.depth)} />
            </SelectTrigger>
            <SelectContent position="popper">
              {depths.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <WebChoice web={web} onChange={setWeb} hint={copy.webOnDeeper} shared={shared} />
        {waits &&
          (names.isError ? (
            <ErrorView error={names.error} retry={() => void names.refetch()} />
          ) : (
            <Text role="status" size="sm" tone="muted">
              {copy.loadingNames}
            </Text>
          ))}
        {start.error &&
          (refusedCodes(start.error)?.includes("plan.depth.covered") ? (
            <Text role="alert">{copy.alreadyPlanned}</Text>
          ) : (
            <ErrorView error={start.error} />
          ))}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" type="button">
              {planCopy.cancel}
            </Button>
          </DialogClose>
          <Button type="submit" disabled={!ready || waits || start.isPending}>
            {copy.submit}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

/** Plans deeper lessons for chapters of an approved course. The plan page shows the result. */
export function GoDeeperDialog({
  rig,
  preset,
  trigger,
}: {
  rig: AvailableRig;
  preset: DeeperPreset;
  trigger: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <GoDeeperContent rig={rig} preset={preset} close={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
