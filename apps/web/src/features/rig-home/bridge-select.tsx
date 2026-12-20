import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
} from "@learn-rig/ui";
import { useId } from "react";
import { ApiError } from "../../api/client.js";
import { usePatchSettings, useSettings, useSettingsValue } from "../../api/queries.js";
import { courseCopy } from "../../copy/course.js";
import { terms } from "../../copy/terms.js";
import { ErrorView } from "../shell/error-view.js";

const NONE = "__none__";

export function BridgeSelect({
  rig,
  bridges,
  label = courseCopy.explainWith,
}: {
  rig: string;
  bridges: readonly { id: string; label: string }[];
  label?: string;
}) {
  const id = useId();
  const settings = useSettings();
  const current = useSettingsValue(settings.data);
  const patch = usePatchSettings();
  if (bridges.length === 0) return null;
  const active = current?.rigs[rig]?.activeBridge;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={active ?? NONE}
        disabled={!current || patch.isPending}
        onValueChange={(value) =>
          patch.mutate({ rigs: { [rig]: { activeBridge: value === NONE ? null : value } } })
        }
      >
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
