import type { RigSummary } from "@learn-rig/contract";
import {
  Heading,
  Label,
  RadioGroup,
  RadioGroupItem,
  Skeleton,
  Switch,
  Text,
  THEME_PREFERENCES,
  THEMES,
} from "@learn-rig/ui";
import { useQuery } from "@tanstack/react-query";
import {
  rigQuery,
  usePatchSettings,
  useRigs,
  useSettings,
  useSettingsValue,
} from "../../api/queries.js";
import { appearance } from "../../lib/storage.js";
import { BridgeSelect } from "../rig-home/bridge-select.js";
import { ErrorView } from "../shell/error-view.js";

function RigBridge({ rig }: { rig: RigSummary }) {
  const detail = useQuery(rigQuery(rig.uuid));
  if (detail.isError) return <ErrorView error={detail.error} retry={() => void detail.refetch()} />;
  if (detail.data?.availability !== "available") return null;
  return <BridgeSelect rig={rig.uuid} bridges={detail.data.manifest.bridges} label={rig.title} />;
}

export function SettingsView() {
  const rigs = useRigs();
  const settings = useSettings();
  const current = useSettingsValue(settings.data);
  const patch = usePatchSettings();
  const value = appearance(current?.theme, current?.calmMode);
  return (
    <section className="max-w-measure space-y-8">
      <Heading level={1}>Settings</Heading>
      {settings.isPending && <Skeleton className="h-32" aria-label="Loading settings" />}
      {settings.isError && (
        <ErrorView error={settings.error} retry={() => void settings.refetch()} />
      )}
      {current && (
        <>
          <section className="space-y-3" aria-labelledby="theme-heading">
            <Heading id="theme-heading" level={2}>
              Theme
            </Heading>
            <RadioGroup
              aria-labelledby="theme-heading"
              value={value.theme}
              onValueChange={(theme) => patch.mutate({ theme })}
            >
              {THEME_PREFERENCES.map((theme) => (
                <div key={theme} className="flex items-start gap-3">
                  <RadioGroupItem className="mt-0.5" id={`theme-${theme}`} value={theme} />
                  <Label className="leading-6" htmlFor={`theme-${theme}`}>
                    {THEMES.find(({ id }) => id === theme)?.label ?? "Match my computer"}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </section>
          <section className="space-y-2">
            <div className="flex items-center gap-3">
              <Switch
                id="calm-mode"
                aria-describedby="calm-description"
                checked={value.calm}
                onCheckedChange={(calmMode) => patch.mutate({ calmMode })}
              />
              <Label htmlFor="calm-mode">Calm mode</Label>
            </div>
            <Text id="calm-description">
              Hides XP, streaks, quests, combos, the collection and fog of war, and turns off
              motion.
            </Text>
          </section>
        </>
      )}
      {patch.error && <ErrorView error={patch.error} />}
      <section className="space-y-3">
        <Heading level={2}>Bridges per rig</Heading>
        {rigs.isError && <ErrorView error={rigs.error} retry={() => void rigs.refetch()} />}
        {rigs.data?.rigs
          .filter(({ availability }) => availability === "available")
          .map((rig) => (
            <RigBridge key={rig.uuid} rig={rig} />
          ))}
      </section>
    </section>
  );
}
