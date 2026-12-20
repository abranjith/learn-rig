import { type FlagGroup, levelIndex, type NodeDetail } from "@learn-rig/contract";
import {
  Badge,
  type BeatMode,
  BeatStepper,
  Button,
  CitationMarker,
  Heading,
  HunchPrompt,
  Icon,
  Skeleton,
  SourcesPanel,
  Text,
  useTheme,
} from "@learn-rig/ui";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { ApiError } from "../../api/client.js";
import { useLayer, useQuestions } from "../../api/queries.js";
import { depthLabel, loadingDepth, missingDepth, stepTitle } from "../../copy/index.js";
import { lessonCopy } from "../../copy/lesson.js";
import { terms } from "../../copy/terms.js";
import * as paths from "../../routes/paths.js";
import { OpDialog } from "../jobs/op-dialog.js";
import { FollowUps } from "../practice/follow-ups.js";
import { useLayerRead } from "../practice/use-layer-read.js";
import type { AvailableRig } from "../rig-home/topic-list.js";
import { ErrorView } from "../shell/error-view.js";
import type { Block } from "./blocks/render-blocks.js";
import { renderBlocks } from "./blocks/render-blocks.js";
import { BridgeCallout } from "./bridge-callout.js";
import { CheatSheetPanel } from "./cheat-sheet-panel.js";
import { focusLevel } from "./focus-level.js";
import { HandOff } from "./hand-off.js";
import { LayerProblems } from "./layer-problems.js";
import { ReportIssue, type ReportTarget } from "./report-issue.js";
import { sourceEntry } from "./sources.js";

function blockText(block: Block): string {
  if (block.kind === "prose") {
    function text(value: unknown): string {
      if (!value || typeof value !== "object") return "";
      if (
        "value" in value &&
        typeof value.value === "string" &&
        (!("type" in value) || value.type !== "html")
      )
        return value.value;
      return "children" in value && Array.isArray(value.children)
        ? value.children.map(text).join("")
        : "";
    }
    return text(block.node);
  }
  if (block.kind === "callout" || block.kind === "analogy")
    return block.blocks.map(blockText).join(" ");
  return "";
}

export function LevelSection({
  rig,
  node,
  level,
  mode,
  onModeChange,
  current,
  focusKey,
  flags = [],
}: {
  rig: AvailableRig;
  node: NodeDetail;
  level: string;
  mode: BeatMode;
  onModeChange: (mode: BeatMode) => void;
  current: boolean;
  focusKey?: string | undefined;
  flags?: readonly FlagGroup[] | undefined;
}) {
  const query = useLayer(rig.uuid, node.canonicalId, level);
  const [complete, setComplete] = useState(false);
  const [sourceIds, setSourceIds] = useState<readonly string[]>();
  const [cheatSheet, setCheatSheet] = useState(false);
  const [report, setReport] = useState<ReportTarget>();
  const [expandedFor, setExpandedFor] = useState<string>();
  const { calm } = useTheme();
  const { key: location, search } = useLocation();
  const [closedCheatsheet, setClosedCheatsheet] = useState<string>();
  const cheatVisible =
    current &&
    (cheatSheet ||
      (closedCheatsheet !== location && new URLSearchParams(search).get("panel") === "cheatsheet"));
  const expanded = current || expandedFor === location;
  const focused = useRef<string | undefined>(undefined);
  const ready = Boolean(query.data);
  const readRef = useLayerRead({
    rig: rig.uuid,
    node: node.canonicalId,
    level,
    contentHash: query.data?.contentHash,
    mode: query.data?.body.beats.length ? mode : "none",
    complete,
    enabled: expanded,
  });
  const questions = useQuestions(rig.uuid, node.canonicalId, level, current && ready);
  const finishLabel = questions.data?.poolSize
    ? lessonCopy.continueToQuestions
    : lessonCopy.finishLesson;
  useEffect(() => {
    if (!ready || !focusKey || focused.current === focusKey) return;
    focused.current = focusKey;
    focusLevel(level, calm);
  }, [ready, focusKey, level, calm]);
  const trigger = useRef<HTMLElement | null>(null);
  const cheatButton = useRef<HTMLButtonElement>(null);
  function cite(ids: readonly string[]) {
    trigger.current = cheatVisible
      ? cheatButton.current
      : (document.activeElement as HTMLElement | null);
    setCheatSheet(false);
    setClosedCheatsheet(location);
    setSourceIds(ids);
  }
  function restoreFocus(event: Event) {
    event.preventDefault();
    (trigger.current ?? cheatButton.current)?.focus();
  }
  const label = depthLabel(rig.manifest.levels, levelIndex(level) ?? 0);
  if (query.isPending) return <Skeleton className="h-60" aria-label={loadingDepth(label)} />;
  if (query.isError) {
    const error = query.error;
    return (
      <section className="space-y-3">
        <Heading level={2}>{label}</Heading>
        {error instanceof ApiError && error.code === "layer_missing" ? (
          <>
            <Text role="alert">{missingDepth(label)}</Text>
            {!node.retired && rig.curriculum.status === "approved" && (
              <OpDialog
                rig={rig}
                op="author"
                fixed={{ node: node.canonicalId, level }}
                trigger={<Button>{terms.goDeeper}</Button>}
              />
            )}
            <ul className="space-y-2">
              {(error.issues.length
                ? error.issues.map(({ path }) => path)
                : node.layers.map(({ levelId }) => levelId)
              ).map((id) => (
                <li key={id}>
                  <Link className="underline" to={paths.lesson(rig.uuid, node.canonicalId, id)}>
                    {depthLabel(rig.manifest.levels, Number(id.slice(1)))}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <ErrorView error={error} retry={() => void query.refetch()} />
        )}
        {error instanceof ApiError && error.code === "rig_unavailable" && (
          <Link className="underline" to={paths.course(rig.uuid)}>
            {lessonCopy.course}
          </Link>
        )}
      </section>
    );
  }
  const { body, sources, problems } = query.data;
  const ctx = { rig: rig.uuid };
  const declarationIndex = rig.manifest.levels.findIndex(({ id }) => id === level);
  const next = declarationIndex < 0 ? undefined : rig.manifest.levels[declarationIndex + 1];
  const deeper = node.layers.some(({ levelId }) => levelId === next?.id) ? next?.id : undefined;
  const writeNext =
    !deeper && node.role === "concept" && !node.retired && rig.curriculum.status === "approved"
      ? next
      : undefined;
  const number = levelIndex(level);
  const reportedBeats =
    flags
      .find(
        ({ level: flagLevel, contentHash }) =>
          flagLevel === number && contentHash === query.data.contentHash,
      )
      ?.flags.flatMap(({ target }) => (target.type === "beat" ? [target.blockId] : [])) ?? [];
  const activeBridge = query.data.bridge;
  const reportedRows = activeBridge
    ? (flags
        .find(
          ({ bridgeId, contentHash }) =>
            bridgeId === activeBridge.id && contentHash === activeBridge.contentHash,
        )
        ?.flags.flatMap(({ target }) => (target.type === "bridge_row" ? [target.blockId] : [])) ??
      [])
    : [];
  return (
    <section className="space-y-5" aria-labelledby={`heading-${level}`}>
      <Heading id={`heading-${level}`} level={2} tabIndex={-1}>
        {current ? (
          label
        ) : (
          <Button
            variant="ghost"
            className="max-w-full justify-start"
            aria-expanded={expanded}
            onClick={() => setExpandedFor(expanded ? undefined : location)}
          >
            {label}
            {!expanded && body.hunches[0] && (
              <Text as="span" tone="muted" className="truncate">
                {body.hunches[0].prompt.map(blockText).join(" ")}
              </Text>
            )}
          </Button>
        )}
      </Heading>
      <div hidden={!expanded} className="space-y-5">
        <LayerProblems problems={problems} />
        {body.hunches.map((hunch) => (
          <HunchPrompt
            key={hunch.line ?? JSON.stringify(hunch.prompt)}
            prompt={renderBlocks(hunch.prompt, ctx)}
            reveal={renderBlocks(hunch.reveal ?? [], ctx)}
          />
        ))}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => cite([])}>
            {lessonCopy.sources}
          </Button>
          {body.cheatsheets.length > 0 && (
            <Button ref={cheatButton} variant="outline" onClick={() => setCheatSheet(true)}>
              {lessonCopy.cheatSheet}
            </Button>
          )}
        </div>
        {!!body.beats.length && (
          <BeatStepper
            mode={mode}
            onModeChange={onModeChange}
            onComplete={() => setComplete(true)}
            labels={{ finish: finishLabel, continue: finishLabel }}
            beats={body.beats.map((beat, index) => ({
              id: beat.id ?? `beat-${index}`,
              content: renderBlocks(beat.blocks, ctx),
              citations: (
                <div className="flex flex-wrap items-center gap-2">
                  {(beat.cite.length > 0 || rig.manifest.citations === "optional") && (
                    <CitationMarker index={index + 1} sourceIds={beat.cite} onActivate={cite} />
                  )}
                  {beat.id && number !== undefined && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={(event) => {
                        if (!beat.id) return;
                        setReport({
                          target: { type: "beat", level: number, blockId: beat.id },
                          contentHash: query.data.contentHash,
                          subject: stepTitle(index + 1, node.title),
                          trigger: event.currentTarget,
                        });
                      }}
                    >
                      <Icon name="flag" size="sm" />
                      {terms.reportProblem}
                    </Button>
                  )}
                  {beat.id && reportedBeats.includes(beat.id) && (
                    <Badge tone="warning">{lessonCopy.reported}</Badge>
                  )}
                </div>
              ),
            }))}
          />
        )}
        <BridgeCallout
          bridge={activeBridge}
          rig={rig}
          current={current}
          onCite={cite}
          onReport={setReport}
          reported={reportedRows}
        />
        <div ref={readRef} aria-hidden="true" />
        {current && (complete || mode === "scroll" || !body.beats.length) && (
          <HandOff rig={rig} node={node.canonicalId} deeper={deeper} writeNext={writeNext}>
            {number !== undefined && (
              <FollowUps rig={rig} node={node.canonicalId} level={level} levelNumber={number} />
            )}
          </HandOff>
        )}
        <SourcesPanel
          sources={sources.map(sourceEntry)}
          open={sourceIds !== undefined}
          onOpenChange={(open) => {
            if (!open) setSourceIds(undefined);
          }}
          highlighted={sourceIds ?? []}
          onCloseAutoFocus={restoreFocus}
        />
        {!!body.cheatsheets.length && (
          <CheatSheetPanel
            sheets={body.cheatsheets}
            open={cheatVisible}
            onOpenChange={(open) => {
              setCheatSheet(open);
              if (!open) setClosedCheatsheet(location);
            }}
            onCite={cite}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (sourceIds === undefined) cheatButton.current?.focus();
            }}
          />
        )}
        {report && (
          <ReportIssue
            rig={rig.uuid}
            node={node.canonicalId}
            report={report}
            onReload={query.refetch}
            onClose={() => setReport(undefined)}
          />
        )}
      </div>
    </section>
  );
}
