import type { LayerResponse } from "@learn-rig/contract";
import {
  AppendixSection,
  Callout,
  Heading,
  SourceList,
  SourcePopover,
  Text,
  useTheme,
} from "@learn-rig/ui";
import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import {
  fromStep,
  lessonCopy,
  lessonProblemCount,
  sourceCount,
  sourceLabels,
  sourcesFor,
} from "../../copy/lesson.js";
import { terms } from "../../copy/terms.js";
import { ExplainWith } from "../course/explain-with.js";
import type { AvailableRig } from "../course/types.js";
import { renderBlocks } from "./blocks/render-blocks.js";
import { BridgeCallout } from "./bridge-callout.js";
import type { LiftedAnalogy } from "./lesson-model.js";
import { stepSources } from "./lesson-model.js";
import type { ReportTarget } from "./report-issue.js";
import { sourceEntry } from "./sources.js";

const GROUP = "learn-more";
export const LEARN_MORE_IDS = {
  sources: "sources",
  cheatSheet: "cheatsheet",
  compare: "bridge",
  analogies: "analogies",
  problems: "problems",
} as const;

/** Opens a Learn more section, scrolls to it and moves focus to its summary. */
export function openLearnMore(id: string, calm = true) {
  const section = document.getElementById(id);
  if (!(section instanceof HTMLDetailsElement)) return;
  section.open = true;
  section.querySelector("summary")?.focus({ preventScroll: true });
  section.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
}

/** The section a link asks for: `?panel=cheatsheet`, `#bridge` or `#sources`. */
function requested(search: string, hash: string): string | undefined {
  if (new URLSearchParams(search).get("panel") === "cheatsheet") return LEARN_MORE_IDS.cheatSheet;
  if (hash === `#${LEARN_MORE_IDS.compare}`) return LEARN_MORE_IDS.compare;
  if (hash === `#${LEARN_MORE_IDS.sources}`) return LEARN_MORE_IDS.sources;
}

/**
 * The lesson's appendix: sources, cheat sheet, comparison, analogies and problems, each only
 * with content, as one group of which a single section is open at a time.
 */
export function LearnMore({
  rig,
  layer,
  analogies,
  reportedRows,
  onReport,
}: {
  rig: AvailableRig;
  layer: LayerResponse;
  analogies: readonly LiftedAnalogy[];
  reportedRows: readonly string[];
  onReport: (report: ReportTarget) => void;
}) {
  const { key, search, hash } = useLocation();
  const handled = useRef<string | undefined>(undefined);
  const { sources, body, problems, bridge } = layer;
  const rows = body.cheatsheets.flatMap(({ rows }) => rows);
  const target = requested(search, hash);
  const ctx = { rig: rig.uuid };
  const { calm } = useTheme();
  const showAll = () => openLearnMore(LEARN_MORE_IDS.sources, calm);
  // Deep links open their section once per navigation.
  useEffect(() => {
    if (!target || handled.current === key) return;
    handled.current = key;
    openLearnMore(target);
  }, [key, target]);
  if (
    !sources.length &&
    !rows.length &&
    !rig.manifest.bridges.length &&
    !analogies.length &&
    !problems.length
  )
    return null;
  const numbered = sources.map((source, index) => ({
    number: index + 1,
    entry: sourceEntry(source),
  }));
  return (
    <section aria-labelledby="learn-more-heading" className="space-y-3">
      <Heading id="learn-more-heading" level={2}>
        {lessonCopy.learnMore}
      </Heading>
      {sources.length > 0 && (
        <AppendixSection
          id={LEARN_MORE_IDS.sources}
          name={GROUP}
          icon="source"
          tone="sky"
          title={lessonCopy.whereFrom}
          hint={`${sourceCount(sources.length)} · ${lessonCopy.whereFromHint}`}
        >
          <SourceList sources={numbered} labels={sourceLabels} />
        </AppendixSection>
      )}
      {rows.length > 0 && (
        <AppendixSection
          id={LEARN_MORE_IDS.cheatSheet}
          name={GROUP}
          icon="cheatsheet"
          tone="yellow"
          title={lessonCopy.cheatSheet}
          hint={lessonCopy.cheatSheetHint}
        >
          <dl className="m-0 space-y-3">
            {rows.map((row, index) => {
              const cited = stepSources(row.cite, sources);
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: Static rows may omit an id.
                <div key={`${index}-${row.id ?? row.line ?? ""}`} className="flex gap-2">
                  <div className="min-w-0 flex-1">
                    {row.term && <dt className="font-semibold">{row.term}</dt>}
                    <dd className="m-0 wrap-anywhere">{row.text}</dd>
                  </div>
                  {cited.length > 0 && (
                    <SourcePopover
                      stepNumber={index + 1}
                      sources={cited}
                      labels={{
                        ...sourceLabels,
                        sourcesForStep: () => sourcesFor(row.term ?? lessonCopy.cheatSheet),
                      }}
                      onShowAll={showAll}
                    />
                  )}
                </div>
              );
            })}
          </dl>
        </AppendixSection>
      )}
      {rig.manifest.bridges.length > 0 && (
        <AppendixSection
          id={LEARN_MORE_IDS.compare}
          name={GROUP}
          icon="bridge"
          tone="lilac"
          title={terms.compareWith(
            rig.manifest.bridges.find(({ id }) => id === bridge?.id)?.label ?? "",
          )}
          hint={lessonCopy.compareHint}
        >
          <div className="space-y-4">
            <ExplainWith compact rig={rig.uuid} bridges={rig.manifest.bridges} />
            <BridgeCallout
              bridge={bridge}
              rig={rig}
              sources={sources}
              onShowAllSources={showAll}
              onReport={onReport}
              reported={reportedRows}
            />
          </div>
        </AppendixSection>
      )}
      {analogies.length > 0 && (
        <AppendixSection
          id={LEARN_MORE_IDS.analogies}
          name={GROUP}
          icon="analogy"
          tone="mint"
          title={lessonCopy.thinkOfItLike}
          hint={lessonCopy.thinkOfItLikeHint}
        >
          <ul className="m-0 list-none space-y-4 p-0">
            {analogies.map(({ step, block }, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Analogies are static and can repeat.
              <li key={`${step}-${index}`} className="space-y-2">
                <Text tone="muted" size="sm">
                  {fromStep(step)}
                </Text>
                {renderBlocks([block], ctx)}
              </li>
            ))}
          </ul>
        </AppendixSection>
      )}
      {problems.length > 0 && (
        <AppendixSection
          id={LEARN_MORE_IDS.problems}
          name={GROUP}
          icon="warning"
          tone="coral"
          title={lessonCopy.problemsInThisLesson}
          hint={lessonProblemCount(problems.length)}
        >
          <Callout type="warning">
            <ul className="list-disc pl-5">
              {problems.map((problem, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: Diagnostics are static and can repeat.
                <li key={`${problem.code}-${index}`}>
                  {problem.field} · {problem.message}
                </li>
              ))}
            </ul>
          </Callout>
        </AppendixSection>
      )}
    </section>
  );
}
