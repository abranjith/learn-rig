import type { RigSummary } from "@learn-rig/contract";
import {
  Heading,
  Label,
  RadioGroup,
  RadioGroupItem,
  SegmentedControl,
  Skeleton,
  Switch,
  Text,
  THEME_PREFERENCES,
  THEMES,
} from "@learn-rig/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useLocation } from "react-router";
import {
  rigQuery,
  usePatchSettings,
  useRigs,
  useSettings,
  useSettingsValue,
} from "../../api/queries.js";
import { settingsCopy } from "../../copy/settings.js";
import { appearance } from "../../lib/storage.js";
import * as paths from "../../routes/paths.js";
import { ExplainWith } from "../course/explain-with.js";
import { ErrorView } from "../shell/error-view.js";

function RigBridge({ rig }: { rig: RigSummary }) {
  const detail = useQuery(rigQuery(rig.uuid));
  if (detail.isError) return <ErrorView error={detail.error} retry={() => void detail.refetch()} />;
  if (detail.data?.availability !== "available") return null;
  return (
    <ExplainWith compact rig={rig.uuid} bridges={detail.data.manifest.bridges} label={rig.title} />
  );
}

export function SettingsView() {
  // The words were a section of this page before they had their own.
  const oldWords = useLocation().hash === "#words";
  const rigs = useRigs();
  const settings = useSettings();
  const current = useSettingsValue(settings.data);
  const patch = usePatchSettings();
  const value = appearance(current?.theme, current?.calmMode);
  if (oldWords) return <Navigate replace to={paths.words()} />;
  return (
    <section className="max-w-measure space-y-8">
      <Heading level={1}>{settingsCopy.settings}</Heading>
      {settings.isPending && (
        <Skeleton className="h-32" aria-label={settingsCopy.loadingSettings} />
      )}
      {settings.isError && (
        <ErrorView error={settings.error} retry={() => void settings.refetch()} />
      )}
      {current && (
        <>
          <section className="space-y-3" aria-labelledby="theme-heading">
            <Heading id="theme-heading" level={2}>
              {settingsCopy.theme}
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
                    {THEMES.find(({ id }) => id === theme)?.label ?? settingsCopy.matchMyComputer}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </section>
          <section className="space-y-3" aria-labelledby="lessons-heading">
            <Heading id="lessons-heading" level={2}>
              {settingsCopy.lessons}
            </Heading>
            <SegmentedControl
              label={settingsCopy.showSteps}
              value={current.lessonMode}
              onValueChange={(lessonMode) => {
                if (lessonMode === "scroll" || lessonMode === "step") patch.mutate({ lessonMode });
              }}
              options={[
                { value: "scroll", label: settingsCopy.allAtOnce },
                { value: "step", label: settingsCopy.oneAtATime },
              ]}
            />
            <Text tone="muted">{settingsCopy.lessonsHint}</Text>
          </section>
          <section className="space-y-2">
            <div className="flex items-center gap-3">
              <Switch
                id="calm-mode"
                aria-describedby="calm-description"
                checked={!value.calm}
                onCheckedChange={(checked) => patch.mutate({ calmMode: !checked })}
              />
              <Label htmlFor="calm-mode">{settingsCopy.calmMode}</Label>
            </div>
            <Text id="calm-description">{settingsCopy.gameHint}</Text>
          </section>
        </>
      )}
      {patch.error && <ErrorView error={patch.error} />}
      <section className="space-y-3">
        <Heading level={2}>{settingsCopy.explainWith}</Heading>
        {rigs.isError && <ErrorView error={rigs.error} retry={() => void rigs.refetch()} />}
        {rigs.data?.rigs
          .filter(({ availability }) => availability === "available")
          .map((rig) => (
            <RigBridge key={rig.uuid} rig={rig} />
          ))}
      </section>
      <Link className="inline-block py-2 text-accent underline" to={paths.words()}>
        {settingsCopy.words}
      </Link>
    </section>
  );
}
