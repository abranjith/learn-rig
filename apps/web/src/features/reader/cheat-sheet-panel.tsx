import type { LayerResponse } from "@learn-rig/contract";
import {
  CitationMarker,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@learn-rig/ui";
import { lessonCopy } from "../../copy/lesson.js";

export function CheatSheetPanel({
  sheets,
  open,
  onOpenChange,
  onCite,
  onCloseAutoFocus,
}: {
  sheets: LayerResponse["body"]["cheatsheets"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCite: (ids: readonly string[]) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto" onCloseAutoFocus={onCloseAutoFocus}>
        <SheetHeader>
          <SheetTitle>{lessonCopy.cheatSheet}</SheetTitle>
          <SheetDescription>{lessonCopy.cheatSheetHint}</SheetDescription>
        </SheetHeader>
        <dl className="space-y-4 px-4 pb-4">
          {sheets
            .flatMap(({ rows }) => rows)
            .map((row, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Static rows may omit an id.
              <div key={`${index}-${row.id ?? row.line ?? ""}`}>
                {row.term && <dt className="font-semibold">{row.term}</dt>}
                <dd>
                  {row.text}
                  {row.cite.length > 0 && (
                    <CitationMarker index={index + 1} sourceIds={row.cite} onActivate={onCite} />
                  )}
                </dd>
              </div>
            ))}
        </dl>
      </SheetContent>
    </Sheet>
  );
}
