import { type Job, nextPhase } from "@learn-rig/contract";
import {
  Button,
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Icon,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Text,
} from "@learn-rig/ui";
import { type FormEvent, type ReactElement, useId, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import { jobPending, useRecentJobs, useStartJob } from "../../api/queries.js";
import { activityCopy } from "../../copy/activity.js";
import { choose, phaseState, terms, writeDepth } from "../../copy/index.js";
import { refreshCopy } from "../../copy/refresh.js";
import { updateCopy } from "../../copy/update.js";
import * as paths from "../../routes/paths.js";
import { chaptersToPlan } from "../course/depth-plan.js";
import type { AvailableRig } from "../course/types.js";
import { type DeeperPreset, GoDeeperContent } from "../plan/go-deeper.js";
import { ErrorView } from "../shell/error-view.js";
import { opLabel } from "./describe.js";
import {
  buildJobRequest,
  type CourseToolRequest,
  type FieldIssues,
  mapJobIssues,
  opDefaults,
  type RigOperation,
} from "./ops.js";

type Scope = "rig" | "track" | "node";
type FixedAuthor = { level: string; node: string };
type OnStarted = (job: Job, request: CourseToolRequest) => void;

const defaultSize = { cols: 100, rows: 30 };
const scopes: { id: Scope; label: string }[] = [
  { id: "rig", label: activityCopy.wholeCourse },
  { id: "track", label: activityCopy.chapters },
  { id: "node", label: activityCopy.oneTopic },
];
const scopeOps: readonly RigOperation[] = ["author", "refresh", "review"];

interface Option {
  id: string;
  title: string;
}

function IssueText({ id, issues }: { id: string; issues: readonly string[] | undefined }) {
  if (!issues?.length) return null;
  return (
    <Text id={id} size="sm" className="text-danger">
      {issues.join(" ")}
    </Text>
  );
}

function OpForm({
  rig,
  op,
  fixed,
  preset,
  close,
  onStarted,
  onPlan,
}: {
  rig: AvailableRig;
  op: RigOperation;
  fixed: FixedAuthor | undefined;
  preset: Readonly<Record<string, unknown>> | undefined;
  close: () => void;
  onStarted: OnStarted | undefined;
  /** The chosen depth isn't part of the course yet, so it is planned first. */
  onPlan: (preset: DeeperPreset) => void;
}) {
  const [form, setForm] = useState<Record<string, unknown>>(() => ({
    ...opDefaults(rig, op),
    ...preset,
    ...fixed,
  }));
  const [flags, setFlags] = useState<Record<string, unknown>>({});
  const [scope, setScope] = useState<Scope>("rig");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const id = useId();
  const navigate = useNavigate();
  const start = useStartJob();
  const recent = useRecentJobs(rig.uuid);
  const tracks = rig.curriculum.tracks.filter(({ retired }) => !retired);
  const nodes = tracks.flatMap(({ nodes }) => nodes.filter(({ retired }) => !retired));
  const levels = rig.manifest.levels.map(({ id, label }) => ({ id, title: label }));
  const phase = nextPhase(rig.phases);
  const scoped = !fixed && scopeOps.includes(op);
  const args = { ...form, rig: rig.uuid };
  if (scoped) {
    if (scope !== "track") Object.assign(args, { tracks: undefined, track: undefined });
    if (scope !== "node") Object.assign(args, { node: undefined });
  }
  if (op === "assess") {
    // Preserve input when toggling the kind, but submit only fields used by that kind.
    if (form.what === "cards") Object.assign(args, { count: undefined });
    else Object.assign(args, { level: undefined });
  }
  const result = buildJobRequest(op, args, flags, defaultSize);
  const scopeField = scope === "node" ? "node" : op === "author" ? "tracks" : "track";
  const selection = form[scopeField];
  const scopeRequired =
    scoped && scope !== "rig" && (!selection || (Array.isArray(selection) && !selection.length));
  const serverIssues =
    start.error instanceof ApiError && start.error.status === 422
      ? mapJobIssues(start.error.issues)
      : undefined;
  const localIssues: FieldIssues = {
    ...(result.ok ? {} : result.issues),
    ...(scopeRequired
      ? {
          [scopeField]: [
            scope === "node" ? activityCopy.chooseATopic : activityCopy.chooseAChapter,
          ],
        }
      : {}),
  };
  const agent = op === "next" || op === "author" || op === "assess";
  const busyJob = recent.data?.find(
    ({ origin, status }) => origin === "shell" && jobPending(status),
  );
  /** Chapters where the chosen lessons need a plan before they can be written. */
  const toPlan =
    result.ok && !scopeRequired && result.request.op === "author"
      ? chaptersToPlan(rig, result.request.args)
      : [];
  const planLevel = levels.find(({ id }) => toPlan.length > 0 && id === form.level);
  const fieldNames = new Set<string>();

  function put(name: string, value: string | boolean | readonly string[], advanced = false) {
    start.reset();
    const update = advanced ? setFlags : setForm;
    update((prev) => ({ ...prev, [name]: value }));
  }
  function field(name: string) {
    fieldNames.add(name);
    const inputId = `${id}-${name}`;
    const issueId = `${inputId}-issue`;
    const issues = localIssues[name] ?? serverIssues?.[name];
    return {
      inputId,
      issue: <IssueText id={issueId} issues={issues} />,
      a11y: {
        "aria-invalid": !!issues?.length,
        "aria-describedby": issues?.length ? issueId : undefined,
      },
    };
  }
  function value(name: string, advanced = false) {
    const current = (advanced ? flags : form)[name];
    return typeof current === "string" ? current : "";
  }
  function input(
    name: string,
    label: string,
    {
      min,
      max,
      number,
      advanced,
      hint,
    }: { min?: number; max?: number; number?: boolean; advanced?: boolean; hint?: string } = {},
  ) {
    const { inputId, issue, a11y } = field(name);
    const hintId = hint ? `${inputId}-hint` : undefined;
    return (
      <div className="space-y-1.5">
        <Label htmlFor={inputId}>{label}</Label>
        <Input
          {...a11y}
          aria-describedby={
            [a11y["aria-describedby"], hintId].filter(Boolean).join(" ") || undefined
          }
          id={inputId}
          type={number ? "number" : "text"}
          min={min}
          max={max}
          step={name === "maxBudgetUsd" ? "any" : undefined}
          value={value(name, advanced)}
          onChange={(event) => put(name, event.target.value, advanced)}
        />
        {hint && (
          <Text id={hintId} size="sm" tone="muted">
            {hint}
          </Text>
        )}
        {issue}
      </div>
    );
  }
  function select(name: string, label: string, options: Option[], optional = false) {
    const { inputId, issue, a11y } = field(name);
    return (
      <div className="space-y-1.5">
        <Label htmlFor={inputId}>{label}</Label>
        <Select
          value={value(name) || (optional ? "none:" : "")}
          onValueChange={(selected) => put(name, selected === "none:" ? "" : selected)}
        >
          <SelectTrigger id={inputId} {...a11y} className="w-full">
            <SelectValue placeholder={choose(label)} />
          </SelectTrigger>
          <SelectContent position="popper">
            {optional && (
              <SelectItem value="none:">
                {name === "level" ? activityCopy.anyDepth : activityCopy.noTopicSelected}
              </SelectItem>
            )}
            {options.map(({ id, title }) => (
              <SelectItem key={id} value={id}>
                {title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {issue}
      </div>
    );
  }
  function check(name: string, label: string, advanced = false, hint?: string) {
    const Control = name === "dryRun" ? Switch : Checkbox;
    const { inputId, issue, a11y } = field(name);
    return (
      <div className="space-y-1">
        <div className="flex items-start gap-2">
          <Control
            id={inputId}
            checked={(advanced ? flags : form)[name] === true}
            onCheckedChange={(checked) =>
              put(name, checked === true ? true : advanced ? "" : false, advanced)
            }
            {...a11y}
          />
          <Label htmlFor={inputId} className="leading-snug">
            {label}
          </Label>
        </div>
        {hint && (
          <Text size="sm" tone="muted">
            {hint}
          </Text>
        )}
        {issue}
      </div>
    );
  }
  function trackPicker() {
    const { issue, a11y } = field("tracks");
    const selected: string[] = Array.isArray(form.tracks) ? form.tracks : [];
    return (
      <fieldset className="space-y-2 rounded-md border border-border p-2" {...a11y}>
        <legend className="px-1 text-sm font-medium">{activityCopy.chapters}</legend>
        {tracks.map((track) => {
          const itemId = `${id}-track-${track.id}`;
          return (
            <div key={track.id} className="flex items-center gap-2">
              <Checkbox
                id={itemId}
                checked={selected.includes(track.id)}
                onCheckedChange={(checked) =>
                  put(
                    "tracks",
                    checked === true
                      ? [...selected, track.id]
                      : selected.filter((id) => id !== track.id),
                  )
                }
              />
              <Label htmlFor={itemId}>{track.title}</Label>
            </div>
          );
        })}
        {!tracks.length && (
          <Text size="sm" tone="muted">
            {activityCopy.noActiveChapters}
          </Text>
        )}
        {issue}
      </fieldset>
    );
  }
  const scopeControls = scoped ? (
    <fieldset className="space-y-2">
      <legend className="pb-2 text-sm font-medium">{activityCopy.scope}</legend>
      <RadioGroup
        className="flex flex-wrap gap-4"
        value={scope}
        onValueChange={(selected) => {
          start.reset();
          setScope(selected as Scope);
        }}
      >
        {scopes.map((option) => (
          <div key={option.id} className="flex items-center gap-2">
            <RadioGroupItem id={`${id}-scope-${option.id}`} value={option.id} />
            <Label htmlFor={`${id}-scope-${option.id}`}>
              {option.id === "track" && op !== "author" ? activityCopy.oneChapter : option.label}
            </Label>
          </div>
        ))}
      </RadioGroup>
      {scope === "track" &&
        (op === "author" ? trackPicker() : select("track", activityCopy.chapter, tracks))}
      {scope === "node" && select("node", activityCopy.topic, nodes)}
    </fieldset>
  ) : null;

  let fields: ReactElement | null = null;
  const limit = () => input("limit", activityCopy.limitTasks, { number: true, min: 1, max: 500 });
  switch (op) {
    case "next":
      fields = (
        <>
          {phase && (
            <Text>
              {phase.title} · {opLabel(phase.op)} · {phaseState[phase.state]}
            </Text>
          )}
          {limit()}
        </>
      );
      break;
    case "author":
      fields = fixed ? null : (
        <>
          {select("level", activityCopy.depth, levels)}
          {scopeControls}
          {check("bridgesOnly", activityCopy.comparisonsOnly)}
          {check("regenerate", activityCopy.rewrite, false, activityCopy.rewriteHint)}
          {limit()}
        </>
      );
      break;
    case "assess":
      fields = (
        <>
          {select("what", activityCopy.what, [
            { id: "cards", title: activityCopy.flashcards },
            { id: "scenarios", title: activityCopy.challenges },
          ])}
          <Text size="sm" tone="muted">
            {activityCopy.scopeHint}
          </Text>
          {trackPicker()}
          {select("node", activityCopy.topic, nodes, true)}
          {form.what === "cards"
            ? select("level", activityCopy.depth, levels, true)
            : input("count", activityCopy.count, { number: true, min: 1, max: 6 })}
          {limit()}
        </>
      );
      break;
    case "refresh":
      fields = (
        <>
          <Text>{refreshCopy.dialogHint}</Text>
          {scopeControls}
          {check("includeUnreadable", activityCopy.retrySources)}
          {limit()}
        </>
      );
      break;
    case "review":
      fields = (
        <>
          {scopeControls}
          {select("level", activityCopy.depth, levels, true)}
          {check("bridges", activityCopy.includeComparisons)}
        </>
      );
      break;
    case "bridge-add":
      fields = (
        <>
          {input("bridge", activityCopy.comparisonName, {
            hint: activityCopy.nameHint,
          })}
          {input("label", activityCopy.label)}
          {input("familiar", activityCopy.whatItMapsFrom, {
            hint: activityCopy.defaultsToTheLabel,
          })}
        </>
      );
      break;
  }
  const advancedFields = (
    <>
      {input("model", activityCopy.model, { advanced: true })}
      {input("maxBudgetUsd", activityCopy.budget, { advanced: true, number: true })}
      {input("concurrency", activityCopy.concurrency, {
        advanced: true,
        number: true,
        min: 1,
        max: 8,
      })}
      {check("gitInit", activityCopy.initGit, true)}
      {op !== "refresh" && check("dryRun", activityCopy.preview, true)}
    </>
  );
  const error = start.error;
  const unknownIssues = Object.entries(serverIssues ?? {}).some(([name]) => !fieldNames.has(name));
  const serverMessage =
    error instanceof ApiError && error.status === 422 && (unknownIssues || !error.issues.length)
      ? describeApiError(error)
      : undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!result.ok || scopeRequired || start.isPending) return;
    if (planLevel) {
      onPlan({ chapters: toPlan, level: planLevel.id });
      return;
    }
    const request = result.request;
    start.mutate(request, {
      onSuccess: (job) => {
        close();
        if (onStarted) onStarted(job, request);
        else void navigate(paths.activityTask(job.id));
      },
      onError: (error) => {
        if (error instanceof ApiError && error.code === "rig_busy") void recent.refetch();
        if (
          error instanceof ApiError &&
          error.issues.some(({ path }) => path.startsWith("flags."))
        ) {
          setAdvancedOpen(true);
        }
      },
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {fields}
      {planLevel && <Text role="status">{updateCopy.planDepthHint(planLevel.title)}</Text>}
      {agent && !planLevel && (
        <Text tone="muted" size="sm">
          {activityCopy.costHint}
        </Text>
      )}
      <Collapsible
        open={advancedOpen}
        onOpenChange={setAdvancedOpen}
        className="space-y-2 rounded-md border border-border p-2"
      >
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" type="button">
            <Icon name="chevron-down" size="sm" /> {activityCopy.advanced}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-3 px-1 pb-1">{advancedFields}</CollapsibleContent>
      </Collapsible>
      {localIssues._form && <Text role="alert">{localIssues._form.join(" ")}</Text>}
      {error instanceof ApiError && error.code === "rig_busy" ? (
        <Text role="alert">
          {activityCopy.busy}
          {busyJob && (
            <>
              .{" "}
              <Link className="text-accent underline" to={paths.activityTask(busyJob.id)}>
                {activityCopy.openTask}
              </Link>
            </>
          )}
        </Text>
      ) : error instanceof ApiError && error.code === "too_many_jobs" ? (
        <Text role="alert">{activityCopy.atCapacity}</Text>
      ) : serverMessage ? (
        <Text role="alert">{serverMessage}</Text>
      ) : (
        error && !(error instanceof ApiError && error.status === 422) && <ErrorView error={error} />
      )}
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline" type="button">
            {activityCopy.cancel}
          </Button>
        </DialogClose>
        <Button type="submit" disabled={!result.ok || scopeRequired || start.isPending}>
          {planLevel
            ? updateCopy.planDepth(planLevel.title)
            : op === "assess" && form.what === "scenarios"
              ? terms.addChallenges
              : opLabel(op)}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function OpDialog({
  open: controlled,
  onOpenChange,
  rig,
  op,
  trigger,
  fixed,
  preset,
  onStarted,
}: {
  rig: AvailableRig;
  op: RigOperation;
  trigger: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  fixed?: FixedAuthor;
  /** Initial form values, such as `{ what: "scenarios", tracks: [id] }` for assess. */
  preset?: Readonly<Record<string, unknown>>;
  onStarted?: OnStarted;
}) {
  const [local, setLocal] = useState(false);
  const [planning, setPlanning] = useState<DeeperPreset>();
  const open = controlled ?? local;
  const setOpen = (next: boolean) => {
    setPlanning(undefined);
    (onOpenChange ?? setLocal)(next);
  };
  const level = fixed && rig.manifest.levels.find(({ id }) => id === fixed.level);
  const node =
    fixed &&
    rig.curriculum.tracks.flatMap(({ nodes }) => nodes).find(({ id }) => id === fixed.node);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        {planning ? (
          <GoDeeperContent rig={rig} preset={planning} close={() => setOpen(false)} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>
                {fixed
                  ? writeDepth(level?.label ?? terms.depth)
                  : op === "assess" && preset?.what === "scenarios"
                    ? terms.addChallenges
                    : opLabel(op)}
              </DialogTitle>
              <DialogDescription>
                {fixed ? (node ? node.title : fixed.node) : rig.title}
              </DialogDescription>
            </DialogHeader>
            <OpForm
              {...{ rig, op, fixed, preset, onStarted }}
              close={() => setOpen(false)}
              onPlan={setPlanning}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
