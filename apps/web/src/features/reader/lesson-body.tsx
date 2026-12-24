import { type FlagGroup, levelIndex, type NodeDetail } from "@learn-rig/contract";
import {
  Badge,
  type BeatMode,
  BeatStepper,
  Button,
  Heading,
  HunchPrompt,
  IconButton,
  LessonStepper,
  Skeleton,
  SourcePopover,
  Text,
  useTheme,
} from "@learn-rig/ui";
import { type ReactNode, useState } from "react";
import { Link } from "react-router";
import { ApiError } from "../../api/client.js";
import { useLayer, useMastery, useQuestions } from "../../api/queries.js";
import { depthLabel, loadingDepth, missingDepth, stepTitle } from "../../copy/index.js";
import { lessonCopy, reportStep, sourceLabels } from "../../copy/lesson.js";
import { terms } from "../../copy/terms.js";
import { updateCopy } from "../../copy/update.js";
import * as paths from "../../routes/paths.js";
import { chaptersToPlan } from "../course/depth-plan.js";
import type { AvailableRig } from "../course/types.js";
import { useGameChrome } from "../game/use-game-chrome.js";
import { OpDialog } from "../jobs/op-dialog.js";
import { GoDeeperDialog } from "../plan/go-deeper.js";
import { FollowUps } from "../practice/follow-ups.js";
import { useLayerRead } from "../practice/use-layer-read.js";
import { ErrorView } from "../shell/error-view.js";
import { renderBlocks } from "./blocks/render-blocks.js";
import { HandOff } from "./hand-off.js";
import { LEARN_MORE_IDS, LearnMore, openLearnMore } from "./learn-more.js";
import {
  handOff,
  hiddenTopics,
  lessonStages,
  liftAnalogies,
  type StageId,
  stageAnchor,
  stepSources,
} from "./lesson-model.js";
import { ReportIssue, type ReportTarget } from "./report-issue.js";
import { goToStage, useLessonStage } from "./use-lesson-stage.js";

/**
 * One depth of a topic: the lesson stepper above the page header, then Quick guess, the steps,
 * Check yourself and the hand-off. `header` (title, depth switcher, status) sits under the stepper.
 */
export function LessonBody({
  rig,
  node,
  level,
  mode,
  header,
  flags = [],
}: {
  rig: AvailableRig;
  node: NodeDetail;
  level: string;
  mode: BeatMode;
  header: ReactNode;
  flags?: readonly FlagGroup[] | undefined;
}) {
  const query = useLayer(rig.uuid, node.canonicalId, level);
  const [complete, setComplete] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [report, setReport] = useState<ReportTarget>();
  const { calm } = useTheme();
  const ready = Boolean(query.data);
  const beats = query.data?.body.beats ?? [];
  const readRef = useLayerRead({
    rig: rig.uuid,
    node: node.canonicalId,
    level,
    contentHash: query.data?.contentHash,
    mode: beats.length ? mode : "none",
    complete,
    enabled: true,
  });
  const questions = useQuestions(rig.uuid, node.canonicalId, level, ready);
  const game = useGameChrome();
  const progress = useMastery(rig.uuid);
  const showRest = complete || mode === "scroll" || !beats.length;
  const stages = lessonStages({
    hunches: query.data?.body.hunches.length ?? 0,
    steps: beats.length,
    questions: questions.data?.poolSize ?? 0,
    mode,
    stepIndex,
  });
  const reached: StageId[] = mode === "step" && complete ? ["learn"] : [];
  const stage = useLessonStage(ready ? stages : [], reached);
  const label = depthLabel(rig.manifest.levels, levelIndex(level) ?? 0);
  /** The chapters to plan first when no part covers this depth yet. */
  const toPlan = node.retired ? [] : chaptersToPlan(rig, { level, node: node.canonicalId });
  if (query.isPending)
    return (
      <>
        {null}
        {header}
        <Skeleton className="h-60" aria-label={loadingDepth(label)} />
      </>
    );
  if (query.isError) {
    const error = query.error;
    return (
      <>
        {null}
        {header}
        <section className="space-y-3">
          <Heading level={2}>{label}</Heading>
          {error instanceof ApiError && error.code === "layer_missing" ? (
            <>
              <Text role="alert">{missingDepth(label)}</Text>
              {toPlan.length > 0 && (
                <GoDeeperDialog
                  rig={rig}
                  preset={{ chapters: toPlan, level }}
                  trigger={<Button>{updateCopy.planDepth(label)}</Button>}
                />
              )}
              {!node.retired && rig.curriculum.status === "approved" && toPlan.length === 0 && (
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
      </>
    );
  }
  const { body, sources } = query.data;
  const lifted = liftAnalogies(body.beats);
  const ctx = { rig: rig.uuid };
  const plan = handOff(rig, node, level, hiddenTopics(game, progress.data?.revealed));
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
  const finishLabel = questions.data?.poolSize
    ? lessonCopy.continueToQuestions
    : lessonCopy.finishLesson;
  return (
    <>
      <LessonStepper
        label={lessonCopy.stepperLabel}
        stages={stages}
        current={stage.current}
        done={stage.done}
        onSelect={(id) => goToStage(stageAnchor(id as StageId), calm)}
      />
      {header}
      <div className="space-y-6">
        {body.hunches.length > 0 && (
          <section id={stageAnchor("guess")} className="space-y-4 scroll-mt-20">
            {body.hunches.map((hunch) => (
              <HunchPrompt
                key={hunch.line ?? JSON.stringify(hunch.prompt)}
                prompt={renderBlocks(hunch.prompt, ctx)}
                reveal={renderBlocks(hunch.reveal ?? [], ctx)}
              />
            ))}
          </section>
        )}
        <section
          id={stageAnchor("learn")}
          aria-labelledby="lesson-learn-heading"
          className="space-y-4 scroll-mt-20"
        >
          <Heading id="lesson-learn-heading" level={2}>
            {lessonCopy.learn}
          </Heading>
          {!!body.beats.length && (
            <BeatStepper
              mode={mode}
              index={stepIndex}
              onIndexChange={setStepIndex}
              {...(mode === "step" ? { onComplete: () => setComplete(true) } : {})}
              labels={{ finish: finishLabel, continue: finishLabel }}
              beats={lifted.beats.map((beat, index) => {
                const cited = stepSources(beat.cite, sources);
                return {
                  id: beat.id ?? `beat-${index}`,
                  content: renderBlocks(beat.blocks, ctx),
                  actions: (
                    <>
                      {beat.id && reportedBeats.includes(beat.id) && (
                        <Badge tone="warning">{lessonCopy.reported}</Badge>
                      )}
                      {cited.length > 0 && (
                        <SourcePopover
                          stepNumber={index + 1}
                          sources={cited}
                          labels={sourceLabels}
                          onShowAll={() => openLearnMore(LEARN_MORE_IDS.sources, calm)}
                        />
                      )}
                      {beat.id && number !== undefined && (
                        <IconButton
                          icon="flag"
                          size="sm"
                          label={reportStep(index + 1)}
                          onClick={(event) => {
                            if (!beat.id) return;
                            setReport({
                              target: { type: "beat", level: number, blockId: beat.id },
                              contentHash: query.data.contentHash,
                              subject: stepTitle(index + 1, node.title),
                              trigger: event.currentTarget,
                            });
                          }}
                        />
                      )}
                    </>
                  ),
                };
              })}
            />
          )}
          <div ref={readRef} aria-hidden="true" />
        </section>
        {/* Plan §5: steps, Check yourself, Learn more, Next topic. Learn more stays in the same
            place in the tree, so it keeps its open section when Check yourself appears. */}
        {showRest && number !== undefined && (
          <FollowUps
            id={stageAnchor("check")}
            rig={rig}
            node={node.canonicalId}
            level={level}
            levelNumber={number}
          />
        )}
        <LearnMore
          rig={rig}
          layer={query.data}
          analogies={lifted.analogies}
          reportedRows={reportedRows}
          onReport={setReport}
        />
        {showRest && <HandOff rig={rig} node={node.canonicalId} plan={plan} />}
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
    </>
  );
}
