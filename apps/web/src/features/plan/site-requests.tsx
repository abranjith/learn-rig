import type { Job, PlanResponse, SiteRequestView } from "@learn-rig/contract";
import { Button, Heading, safeHttpsUrl, Text } from "@learn-rig/ui";
import { type ReactNode, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { usePlan, useStartJob } from "../../api/queries.js";
import { taskLabel } from "../../copy/activity.js";
import { requestCopy as copy } from "../../copy/requests.js";
import * as paths from "../../routes/paths.js";
import { ErrorView } from "../shell/error-view.js";
import { useShowToast } from "../shell/toast-provider.js";
import { depthLabels } from "./chapter-list.js";
import { usePlanEditing } from "./editing.js";
import { type PlanEditIntent, requestId, requestKey, SITE_REQUESTS } from "./edits.js";
import type { PlanTask } from "./use-plan-task.js";

type Answer = Extract<PlanEditIntent, { type: "answer-request" }>["answer"];
type Lesson = SiteRequestView["lessons"][number];
/** The most topics one task takes. The others stay listed for the next one. */
const MAX_TOPICS = 50;

const answerOf = ({ args }: Pick<Job, "args">) =>
  Array.isArray(args.edits)
    ? args.edits.find((edit) => edit?.type === "answer-request")
    : undefined;

/** Says what an answer did, because the page's own status can be out of view. */
export function useAnswerToast({ job, working }: PlanTask) {
  const showToast = useShowToast();
  /** The task this page saw running, so a reload doesn't say it again. */
  const seen = useRef<string>(undefined);
  useEffect(() => {
    if (!job || job.op !== "plan-edit") return;
    if (working) {
      seen.current = job.id;
      return;
    }
    if (seen.current !== job.id) return;
    seen.current = undefined;
    const edit = answerOf(job);
    if (!edit || job.status !== "succeeded") return;
    const site = edit.target?.type === "site";
    const message =
      edit.answer === "allow"
        ? site
          ? copy.siteAllowed
          : copy.pageAdded
        : edit.answer === "refuse" && site
          ? copy.siteRefused
          : undefined;
    if (message !== undefined) showToast({ message });
  }, [job, working, showToast]);
}

/** Rewrites the lessons of one depth that were written without the site. */
function Rewrite({
  rig,
  level,
  depth,
  lessons,
  source,
  disabled,
}: {
  rig: string;
  level: string;
  depth: string;
  lessons: readonly Lesson[];
  /** The site or page they can use now. */
  source: string;
  disabled: boolean;
}) {
  const start = useStartJob();
  const navigate = useNavigate();
  /** A second click can come before the first one has disabled the button. */
  const asking = useRef(false);
  const nodes = [...new Set(lessons.map(({ node }) => node))].slice(0, MAX_TOPICS);
  const text = copy.rewrite(nodes.length, depth);
  return (
    <>
      <Button
        variant="outline"
        aria-label={copy.about(text, source)}
        disabled={disabled || start.isPending}
        onClick={() => {
          if (asking.current) return;
          asking.current = true;
          start.mutate(
            { op: "author", rig, args: { nodes, level, regenerate: true, bridgesOnly: false } },
            {
              onSuccess: ({ id }) => void navigate(paths.activityTask(id)),
              onSettled: () => {
                asking.current = false;
              },
            },
          );
        }}
      >
        {text}
      </Button>
      {start.error && <ErrorView error={start.error} />}
    </>
  );
}

function Entry({ request, response }: { request: SiteRequestView; response: PlanResponse }) {
  const editing = usePlanEditing();
  const { target, state, lessons } = request;
  const site = target.type === "site";
  const name = site ? target.host : target.url;
  const href = site ? undefined : safeHttpsUrl(target.url);
  const depthOf = (level: string) => depthLabels(response.plan, [level])[0] ?? "";
  const levels = [...new Set(lessons.map(({ level }) => level))].sort();
  const disabled = !editing || editing.disabled;
  const button = (answer: Answer, text: string, id?: string) => (
    <Button
      {...(id === undefined ? {} : { id })}
      variant={answer === "allow" ? "outline" : "ghost"}
      aria-label={copy.about(text, name)}
      disabled={disabled}
      onClick={() => editing?.edit({ type: "answer-request", target, answer })}
    >
      {text}
    </Button>
  );
  let title: ReactNode;
  if (state === "ready") title = copy.ready(name);
  else if (site) title = copy.asked(lessons.length, name);
  else title = copy.askedForPage(lessons[0]?.title ?? "");
  return (
    <li className="space-y-2 py-3">
      <Text className="font-medium wrap-anywhere">{title}</Text>
      {state === "open" && !site && (
        <Text size="sm" className="wrap-anywhere">
          {href === undefined ? (
            target.url
          ) : (
            <a
              className="text-accent underline underline-offset-2"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {href}
            </a>
          )}
        </Text>
      )}
      <ul className="space-y-1">
        {lessons.map(({ node, title: topic, level, reason, written }) => (
          <li key={`${node}-${level}`} className="text-sm text-fg-muted wrap-anywhere">
            {copy.lesson(topic, depthOf(level), reason)}
            {!written && ` · ${copy.notWritten}`}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {state === "ready" ? (
          <>
            {levels.map((level) => (
              <Rewrite
                key={level}
                rig={response.rig.uuid}
                level={level}
                depth={depthOf(level)}
                lessons={lessons.filter((lesson) => lesson.level === level)}
                source={name}
                disabled={disabled}
              />
            ))}
            {button("dismiss", copy.keep, requestId(target))}
          </>
        ) : (
          <>
            {button("allow", site ? copy.allow : copy.addPage, requestId(target))}
            {button("refuse", site ? copy.refuse : copy.refusePage)}
          </>
        )}
      </div>
    </li>
  );
}

/** The only place that answers what lessons asked for. */
export function SiteRequests({ response, level }: { response: PlanResponse; level: 2 | 3 }) {
  const { siteRequests } = response;
  const { hash } = useLocation();
  const linked = hash === `#${SITE_REQUESTS}`;
  // The link here is followed before the plan has loaded, so the browser finds nothing to show.
  useEffect(() => {
    if (linked) document.getElementById(SITE_REQUESTS)?.focus();
  }, [linked]);
  if (siteRequests.length === 0) return null;
  return (
    <section
      aria-labelledby={SITE_REQUESTS}
      className="space-y-2 rounded-xl border border-border bg-surface p-4"
    >
      <Heading level={level} id={SITE_REQUESTS} tabIndex={-1}>
        {copy.heading}
      </Heading>
      <Text tone="muted">{copy.hint}</Text>
      <ul className="divide-y divide-border">
        {siteRequests.map((request) => (
          <Entry key={requestKey(request.target)} request={request} response={response} />
        ))}
      </ul>
    </section>
  );
}

/** On other pages: how many requests wait, and the way to them. */
export function SiteRequestsLink({ rig }: { rig: string }) {
  const count = usePlan(rig).data?.siteRequests.length ?? 0;
  if (count === 0) return null;
  return (
    <Text>
      <Link
        className="text-accent underline underline-offset-4"
        to={`${paths.coursePlan(rig)}#${SITE_REQUESTS}`}
      >
        {copy.link(count)}
      </Link>
    </Text>
  );
}
