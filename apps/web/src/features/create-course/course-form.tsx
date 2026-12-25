import type { NewRigOptions } from "@learn-rig/contract";
import { Button, Checkbox, Input, Label, Text, Textarea } from "@learn-rig/ui";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ApiError } from "../../api/client.js";
import { describeApiError } from "../../api/errors.js";
import { useCreateCourse } from "../../api/queries.js";
import { createCopy as copy } from "../../copy/create.js";
import { readNewCourseDraft, writeNewCourseDraft } from "../../lib/storage.js";
import * as paths from "../../routes/paths.js";
import { useShowToast } from "../shell/toast-provider.js";
import { AddSourceDialog } from "./add-source-dialog.js";
import {
  ADVANCED_FIELDS,
  buildNewRigRequest,
  courseId,
  draftOf,
  FIELDS,
  type Field,
  type FieldErrors,
  type CourseForm as Form,
  formFromDraft,
  mapServerIssues,
  SOURCE_FIELDS,
} from "./model.js";

type TextField = Exclude<Field, "sources" | "gitConsent">;

function FieldError({ id, children }: { id: string; children: string | undefined }) {
  return (
    children !== undefined && (
      <Text id={id} size="sm" className="text-danger">
        {children}
      </Text>
    )
  );
}

function Section({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <details
      open={open}
      onToggle={(event) => onToggle(event.currentTarget.open)}
      className="rounded-md border border-border px-4"
    >
      <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">{title}</summary>
      <div className="space-y-5 pt-2 pb-4">{children}</div>
    </details>
  );
}

export function CourseForm({ options }: { options: NewRigOptions }) {
  const prefix = useId();
  const navigate = useNavigate();
  const create = useCreateCourse();
  const showToast = useShowToast();
  const [form, setForm] = useState<Form>(() => formFromDraft(readNewCourseDraft()));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [problem, setProblem] = useState<string>();
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  /** A second click can come before the first one has disabled the button. */
  const asking = useRef(false);
  /** Set when the errors come from pressing the button: only then does focus move. */
  const moveFocus = useRef(false);

  const fieldId = (field: Field) => `${prefix}-${field}`;
  const privacyId = `${prefix}-privacy`;

  function change(next: Partial<Form>) {
    const changed = { ...form, ...next };
    setForm(changed);
    writeNewCourseDraft(draftOf(changed));
    setErrors((current) => {
      const kept = { ...current };
      for (const field of Object.keys(next) as Field[]) delete kept[field];
      // The short name comes from the topic until it is edited.
      if ("topic" in next && form.id === undefined) delete kept.id;
      return kept;
    });
  }

  function show(found: FieldErrors) {
    moveFocus.current = true;
    setErrors(found);
    if (SOURCE_FIELDS.some((field) => found[field])) setSourcesOpen(true);
    if (ADVANCED_FIELDS.some((field) => found[field])) setAdvancedOpen(true);
    if (found.sources === undefined) return;
    // What is no longer offered can't be unticked, so it goes.
    const offered = new Set(options.sources.map(({ id }) => id));
    setForm((current) => ({
      ...current,
      sources: current.sources.filter((id) => offered.has(id)),
    }));
  }

  // Runs once the errors are on the page and their section is open.
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    const first = FIELDS.find((field) => errors[field] !== undefined);
    if (first) document.getElementById(`${prefix}-${first}`)?.focus();
  }, [errors, prefix]);

  function submit() {
    if (asking.current) return;
    setProblem(undefined);
    const built = buildNewRigRequest(form, options);
    if ("errors" in built) {
      show(built.errors);
      return;
    }
    setErrors({});
    asking.current = true;
    create.mutate(built.request, {
      onSuccess: (job) => {
        writeNewCourseDraft(draftOf(form, built.request.id));
        void navigate(paths.activityTask(job.id));
      },
      onError: (error) => {
        const text = describeApiError(error);
        const found = error instanceof ApiError ? mapServerIssues(error, text) : undefined;
        if (found) show(found);
        else setProblem(text);
      },
      onSettled: () => {
        asking.current = false;
      },
    });
  }

  function field(
    name: TextField,
    label: string,
    {
      hint,
      long = false,
      isPrivate = false,
      value = form[name] ?? "",
      ...props
    }: {
      hint?: string;
      long?: boolean;
      /** The note on privacy is about this answer. */
      isPrivate?: boolean;
      value?: string;
      inputMode?: "decimal" | "url";
      placeholder?: string;
    } = {},
  ) {
    const id = fieldId(name);
    const error = errors[name];
    const describedBy = [
      error !== undefined && `${id}-error`,
      hint !== undefined && `${id}-hint`,
      isPrivate && privacyId,
    ]
      .filter(Boolean)
      .join(" ");
    const Control = long ? Textarea : Input;
    return (
      <div className="space-y-2">
        <Label className="leading-normal" htmlFor={id}>
          {label}
        </Label>
        <Control
          id={id}
          className={long ? "min-h-20" : "min-h-11"}
          autoComplete="off"
          value={value}
          aria-invalid={error !== undefined}
          aria-describedby={describedBy || undefined}
          onChange={(event) => change({ [name]: event.target.value })}
          {...props}
        />
        <FieldError id={`${id}-error`}>{error}</FieldError>
        {hint !== undefined && (
          <Text id={`${id}-hint`} size="sm" tone="muted">
            {hint}
          </Text>
        )}
      </div>
    );
  }

  const sourcesId = fieldId("sources");
  const gitId = fieldId("gitConsent");
  return (
    <form
      noValidate
      aria-label={copy.title}
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Text>{copy.intro}</Text>
      <Text id={privacyId}>{copy.privacy}</Text>
      {field("topic", copy.topic, { hint: copy.topicHint, isPrivate: true })}
      {field("goal", copy.goal, { long: true, isPrivate: true })}
      {field("prior", copy.prior, { long: true, isPrivate: true })}
      {field("time", copy.time, { hint: copy.timeHint, isPrivate: true })}
      {field("compare", copy.compare, { hint: copy.compareHint, isPrivate: true })}
      {field("id", copy.shortName, {
        hint: copy.shortNameHint,
        value: courseId(form, options),
      })}

      <Section title={copy.chooseSources} open={sourcesOpen} onToggle={setSourcesOpen}>
        <fieldset
          id={sourcesId}
          tabIndex={-1}
          aria-describedby={`${errors.sources ? `${sourcesId}-error ` : ""}${sourcesId}-hint`}
          className="min-w-0 space-y-2"
        >
          <legend className="font-medium text-sm">{copy.ownSources}</legend>
          <FieldError id={`${sourcesId}-error`}>{errors.sources}</FieldError>
          {options.sources.length > 0 ? (
            <>
              <Text id={`${sourcesId}-hint`} size="sm" tone="muted">
                {copy.ownSourcesHint}
              </Text>
              {options.sources.map(({ id, type }) => (
                <div key={id} className="flex min-h-11 items-center gap-3">
                  <Checkbox
                    id={`${sourcesId}-${id}`}
                    checked={form.sources.includes(id)}
                    onCheckedChange={(checked) =>
                      change({
                        sources:
                          checked === true
                            ? [...form.sources, id]
                            : form.sources.filter((source) => source !== id),
                      })
                    }
                  />
                  <Label
                    className="min-w-0 flex-wrap break-all py-2 leading-normal"
                    htmlFor={`${sourcesId}-${id}`}
                  >
                    {id} <span className="text-fg-muted">{copy.sourceType[type]}</span>
                  </Label>
                </div>
              ))}
            </>
          ) : (
            <Text id={`${sourcesId}-hint`} size="sm" tone="muted">
              {copy.noSources}
            </Text>
          )}
          <AddSourceDialog
            sources={options.sources}
            onAdded={({ id }) => {
              change({ sources: [...form.sources.filter((source) => source !== id), id] });
              showToast({ message: copy.addSource.added(id) });
            }}
          />
        </fieldset>
        {field("preferSites", copy.preferSites, { hint: copy.onePerLine, long: true })}
        {field("avoidSites", copy.avoidSites, { hint: copy.onePerLine, long: true })}
        {field("startPages", copy.startPages, {
          hint: copy.onePerLine,
          long: true,
          inputMode: "url",
        })}
      </Section>

      <Section title={copy.advanced} open={advancedOpen} onToggle={setAdvancedOpen}>
        {field("model", copy.model)}
        {field("limit", copy.limit, { hint: copy.limitHint, inputMode: "decimal" })}
      </Section>

      {options.needsGitConsent && (
        <div className="space-y-2">
          <div className="flex min-h-11 items-center gap-3">
            <Checkbox
              id={gitId}
              checked={form.gitConsent}
              aria-invalid={errors.gitConsent !== undefined}
              aria-describedby={`${errors.gitConsent ? `${gitId}-error ` : ""}${gitId}-hint`}
              onCheckedChange={(checked) => change({ gitConsent: checked === true })}
            />
            <Label className="py-2 leading-normal" htmlFor={gitId}>
              {copy.git}
            </Label>
          </div>
          <FieldError id={`${gitId}-error`}>{errors.gitConsent}</FieldError>
          <Text id={`${gitId}-hint`} size="sm" tone="muted">
            {copy.gitHint}
          </Text>
        </div>
      )}

      <div className="space-y-3">
        {problem !== undefined && <Text role="alert">{problem}</Text>}
        <Text id={`${prefix}-usage`} size="sm" tone="muted">
          {copy.usage}
        </Text>
        <Button
          type="submit"
          className="w-full sm:w-auto"
          disabled={create.isPending}
          aria-describedby={`${prefix}-usage`}
        >
          {create.isPending ? copy.starting : copy.start}
        </Button>
      </div>
    </form>
  );
}
