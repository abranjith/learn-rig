import type { Job, JobLogEvent, RigDetail } from "@learn-rig/contract";
import { AppendixSection, Icon, Text } from "@learn-rig/ui";
import { useQueries } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { jobPending } from "../../api/queries.js";
import { activityCopy } from "../../copy/activity.js";
import { unknownCode } from "../../copy/course.js";
import { progressCopy as copy } from "../../copy/progress.js";
import * as paths from "../../routes/paths.js";
import { cliCommand } from "./describe.js";
import { jobLogQuery } from "./job-log.js";
import { JobOutput, type useJobOutput } from "./job-output.js";
import { LINK } from "./steps.js";
import type { useJobStream } from "./stream.js";

/** Where the page belongs: the course, or Home for a task without one. */
export function BackLink({ job, course }: { job: Job; course: RigDetail | undefined }) {
  const to = job.rigUuid === null ? paths.home() : paths.course(job.rigUuid);
  const name = job.rigUuid === null ? copy.home : (course?.title ?? job.rigId ?? copy.home);
  return (
    <Link className={`inline-flex min-h-11 items-center gap-1 ${LINK}`} to={to}>
      <Icon name="chevron-left" size="sm" className="shrink-0" />
      <span className="wrap-anywhere">{copy.back(name)}</span>
    </Link>
  );
}

/** "claude-code" as a name. No agent is known here: any adapter may have done the work. */
const agentName = (id: string) =>
  id
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

const unique = (items: readonly string[]) => [...new Set(items)];
const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** Only a limit the learner set. The default of one lesson isn't theirs. */
function ownLimit({ args }: Pick<Job, "args">): { label: string; value: number } | undefined {
  const flags = (typeof args.flags === "object" && args.flags !== null ? args.flags : {}) as Record<
    string,
    unknown
  >;
  const total = args.maxTotalUsd ?? flags.maxTotalUsd;
  if (typeof total === "number") return { label: copy.limit, value: total };
  if (typeof flags.maxBudgetUsd === "number")
    return { label: copy.limitEach, value: flags.maxBudgetUsd };
  return undefined;
}

/** Which agent and model did the work, from the logs of the task and of the jobs inside it. */
export function runFacts(logs: readonly (readonly JobLogEvent[])[]) {
  const events = logs.flat();
  const starts = events.filter((event) => event.type === "job_start");
  return {
    agents: unique(
      starts.flatMap(({ agent }) =>
        agent ? [`${agentName(agent.adapter)} ${agent.version}`] : [],
      ),
    ),
    models: unique(
      events.flatMap((event) => (event.type === "agent_started" ? [event.model] : [])),
    ),
    atOnce: Math.max(0, ...starts.flatMap((s) => (s.agent ? [s.concurrency] : []))),
  };
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="sm:grid sm:grid-cols-[14rem_1fr] sm:gap-4">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}

function RunFacts({
  job,
  logs,
  ended,
}: {
  job: Job;
  logs: readonly (readonly JobLogEvent[])[];
  /** Jobs inside this one whose logs the page hasn't read. */
  ended: readonly string[];
}) {
  const more = useQueries({ queries: ended.map((id) => jobLogQuery(id)) });
  const { agents, models, atOnce } = runFacts([
    ...logs,
    ...more.flatMap(({ data }) => (data ? [data] : [])),
  ]);
  const reading = more.some(({ isPending }) => isPending);
  const limit = ownLimit(job);
  return (
    <dl className="space-y-3">
      {agents.length > 0 && (
        <>
          <Fact label={copy.agent}>{agents.join(", ")}</Fact>
          <Fact label={copy.model}>
            {models.length > 0
              ? models.join(", ")
              : reading
                ? copy.readingModels
                : jobPending(job.status)
                  ? copy.notKnownYet
                  : copy.notRecorded}
          </Fact>
          <Fact label={copy.thinking}>{copy.agentDefault}</Fact>
          <Fact label={copy.atOnce}>{atOnce}</Fact>
        </>
      )}
      {limit && <Fact label={limit.label}>{dollars.format(limit.value)}</Fact>}
      {job.startedAt !== null && (
        <Fact label={copy.started}>{when.format(new Date(job.startedAt))}</Fact>
      )}
      <Fact label={copy.startedFrom}>
        {job.origin === "shell" ? copy.fromApp : copy.fromTerminal}
      </Fact>
    </dl>
  );
}

export function HowItRuns(props: Parameters<typeof RunFacts>[0]) {
  return (
    <AppendixSection icon="settings" tone="neutral" title={copy.how} hint={copy.howHint} lazy>
      <RunFacts {...props} />
    </AppendixSection>
  );
}

export function Technical({
  job,
  stream,
  output,
}: {
  job: Job;
  stream: ReturnType<typeof useJobStream>;
  output: ReturnType<typeof useJobOutput>;
}) {
  // Only a terminal can answer, so the section opens by itself for a question.
  const asks = output.asks && job.origin === "shell" && job.status === "running";
  const command = cliCommand(job.rigId ?? job.rigUuid ?? "<rig>", job.op, job.args);
  return (
    <>
      {asks && <Text role="alert">{copy.waitsForAnswer}</Text>}
      {stream.lastError && <Text role="alert">{stream.lastError.message}</Text>}
      <AppendixSection
        icon="terminal"
        tone="neutral"
        title={copy.technical}
        hint={copy.technicalHint}
        defaultOpen={asks}
        lazy
      >
        <div className="space-y-4">
          <dl className="space-y-3">
            <Fact label={copy.command}>
              <code className="font-mono text-sm">{command}</code>
            </Fact>
            <Fact label={copy.taskId}>
              <code className="font-mono text-sm">{job.id}</code>
            </Fact>
            {!jobPending(job.status) && (
              <Fact label={copy.exitCode}>{job.exitCode ?? unknownCode}</Fact>
            )}
          </dl>
          {stream.connection === "connecting" && (
            <Text size="sm" tone="muted">
              {activityCopy.connecting}
            </Text>
          )}
          {stream.truncated && (
            <Text size="sm" tone="muted">
              {activityCopy.trimmed}
            </Text>
          )}
          {job.origin === "cli" ? (
            <Text>{activityCopy.cliOutput}</Text>
          ) : (
            <JobOutput
              output={output}
              inputEnabled={job.status === "running" && stream.connection === "open"}
              onInput={stream.send}
              onResize={stream.resize}
            />
          )}
        </div>
      </AppendixSection>
    </>
  );
}
