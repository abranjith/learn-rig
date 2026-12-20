import {
  Label,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
} from "@learn-rig/ui";
import { useId, useState } from "react";
import { useLocation } from "react-router";
import { ApiError } from "../../api/client.js";
import { usePatchSettings, useSettings, useSettingsValue } from "../../api/queries.js";
import { courseCopy } from "../../copy/course.js";
import { terms } from "../../copy/terms.js";
import { ErrorView } from "../shell/error-view.js";

const NONE = "__none__";

export function ExplainWith({
  compact = false,
  rig,
  bridges,
  label = courseCopy.explainWith,
}: {
  rig: string;
  bridges: readonly { id: string; label: string }[];
  label?: string;
  compact?: boolean;
}) {
  const { key } = useLocation();
  const [status, setStatus] = useState<{ key: string; text: string }>();
  const id = useId();
  const settings = useSettings();
  const current = useSettingsValue(settings.data);
  const patch = usePatchSettings();
  if (bridges.length === 0) return null;
  const active = current?.rigs[rig]?.activeBridge;
  const disabled = !current || patch.isPending;
  function change(value: string) {
    setStatus(undefined);
    patch.mutate(
      { rigs: { [rig]: { activeBridge: value === NONE ? null : value } } },
      {
        onSuccess: () =>
          setStatus({
            key,
            text: courseCopy.comparison(bridges.find((b) => b.id === value)?.label),
          }),
      },
    );
  }
  return (
    <div className="min-w-0 space-y-2 [&_[data-slot=toggle-group]]:max-w-full [&_[data-slot=toggle-group]]:flex-wrap [&_[data-slot=toggle-group-item]]:h-auto [&_[data-slot=toggle-group-item]]:min-h-9 [&_[data-slot=toggle-group-item]]:max-w-full [&_[data-slot=toggle-group-item]]:whitespace-normal">
      {!compact && bridges.length <= 2 ? (
        <>
          <span className="text-sm font-semibold">{label}</span>
          <SegmentedControl
            label={label}
            value={active ?? NONE}
            onValueChange={change}
            options={[
              { value: NONE, label: courseCopy.plainWords, disabled },
              ...bridges.map((b) => ({ value: b.id, label: terms.compareWith(b.label), disabled })),
            ]}
          />
        </>
      ) : (
        <>
          <Label htmlFor={id}>{label}</Label>
          <Select value={active ?? NONE} disabled={disabled} onValueChange={change}>
            <SelectTrigger id={id}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{courseCopy.plainWords}</SelectItem>
              {bridges.map((bridge) => (
                <SelectItem key={bridge.id} value={bridge.id}>
                  {terms.compareWith(bridge.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </>
      )}{" "}
      {!compact && status?.key === key && (
        <p role="status" className="rounded-lg bg-hl-lilac-soft p-2 text-sm">
          {status.text}
        </p>
      )}
      {patch.error &&
        (patch.error instanceof ApiError && patch.error.status === 422 ? (
          <Text role="alert">{courseCopy.comparisonUnavailable}</Text>
        ) : (
          <ErrorView error={patch.error} />
        ))}
      {settings.error && <ErrorView error={settings.error} retry={() => void settings.refetch()} />}
    </div>
  );
}
