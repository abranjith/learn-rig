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
import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import {
  rigQuery,
  usePatchSettings,
  useRigs,
  useSettings,
  useSettingsValue,
} from "../../api/queries.js";
import { glossary } from "../../copy/index.js";
import { settingsCopy } from "../../copy/settings.js";
import { appearance } from "../../lib/storage.js";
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

/** Opens and scrolls to "What words mean" when the hash is #words, on load and on change. */
function useWordsHash() {
  const { hash } = useLocation();
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const words = ref.current;
    if (hash !== "#words" || !words) return;
    words.open = true;
    words.scrollIntoView({ block: "start" });
  }, [hash]);
  return ref;
}

export function SettingsView() {
  const words = useWordsHash();
  const rigs = useRigs();
  const settings = useSettings();
  const current = useSettingsValue(settings.data);
  const patch = usePatchSettings();
  const value = appearance(current?.theme, current?.calmMode);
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
      <details id="words" ref={words}>
        <summary>{settingsCopy.words}</summary>
        <dl className="space-y-3">
          {glossary.map((entry) => (
            <div key={entry.id}>
              <dt className="font-semibold">{entry.term}</dt>
              <dd>
                {entry.meaning}{" "}
                {entry.cli && (
                  <span>
                    {settingsCopy.command} <code>{entry.cli}</code>
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}
