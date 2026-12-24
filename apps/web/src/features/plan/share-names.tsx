import {
  type OpenWeb,
  type OpenWebName,
  openWebNamesDigest,
  sharedNames,
} from "@learn-rig/contract";
import { Checkbox, Label, Text } from "@learn-rig/ui";
import { useId, useState } from "react";
import { updateCopy as copy } from "../../copy/update.js";

export interface SharedNames {
  readonly names: readonly OpenWebName[];
  readonly isShared: (name: OpenWebName) => boolean;
  readonly share: (name: OpenWebName, shared: boolean) => void;
  /** What the request says about them; nothing for a course without private sources. */
  readonly agreement: () => Promise<{ shareNames?: string; keepPrivate?: string[] }>;
}

/** Which names the learner shares for one search: all of them until some are unticked. */
export function useSharedNames(openWeb: OpenWeb | undefined): SharedNames {
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const names = openWeb?.private ? openWeb.names : [];
  // Names can change while the dialog is open, so only what is still there is kept private.
  const keepPrivate = [...new Set(names.map(({ id }) => id))].filter((id) => kept.has(id));
  const shared = sharedNames(names, keepPrivate);
  return {
    names,
    isShared: (name) => shared.includes(name),
    share: ({ id }, share) =>
      setKept((before) => {
        const next = new Set(before);
        if (share) next.delete(id);
        else next.add(id);
        return next;
      }),
    agreement: async () =>
      openWeb?.private
        ? {
            shareNames: await openWebNamesDigest(shared),
            ...(keepPrivate.length === 0 ? {} : { keepPrivate }),
          }
        : {},
  };
}

/** The exact names a search may use, all of them in view. A chapter takes its topics with it. */
export function ShareNames({ shared }: { shared: SharedNames }) {
  const id = useId();
  const { names, isShared, share } = shared;
  if (names.length === 0) return null;
  const chapters = new Map(
    names.filter(({ kind }) => kind === "chapter").map((name) => [name.id, isShared(name)]),
  );
  const hidesTopic = names.some((name) => name.kind === "topic" && !isShared(name));
  return (
    <fieldset
      className="space-y-2 rounded-md border border-border p-3"
      aria-describedby={`${id}-hint`}
    >
      <legend className="px-1 text-sm font-medium">{copy.names}</legend>
      <Text id={`${id}-hint`} size="sm" tone="muted">
        {copy.namesHint}
      </Text>
      <ul>
        {names.map((name, index) => {
          const inputId = `${id}-${index}`;
          const inChapter = name.chapter !== undefined;
          return (
            <li
              key={`${name.kind}-${name.id}-${name.name}`}
              className={`flex items-start gap-3 py-1.5${inChapter ? " pl-6" : ""}`}
            >
              <Checkbox
                id={inputId}
                checked={isShared(name)}
                disabled={inChapter && chapters.get(name.chapter ?? "") === false}
                onCheckedChange={(checked) => share(name, checked === true)}
              />
              <Label htmlFor={inputId} className="min-w-0 leading-snug wrap-anywhere">
                {name.name}{" "}
                <span className="font-normal text-fg-muted">{copy.nameKinds[name.kind]}</span>
              </Label>
            </li>
          );
        })}
      </ul>
      <Text size="sm" tone="muted" role="status">
        {hidesTopic && copy.keptPrivate}
      </Text>
    </fieldset>
  );
}

/** Whether to search the web, and with which names. */
export function WebChoice({
  web,
  onChange,
  hint,
  shared,
}: {
  web: boolean;
  onChange: (web: boolean) => void;
  /** What a search may use besides the names. */
  hint: string;
  shared: SharedNames;
}) {
  const id = useId();
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className="flex items-start gap-2">
          <Checkbox
            id={id}
            checked={web}
            aria-describedby={`${id}-hint`}
            onCheckedChange={(checked) => onChange(checked === true)}
          />
          <Label htmlFor={id} className="leading-snug">
            {copy.web}
          </Label>
        </div>
        <Text id={`${id}-hint`} size="sm" tone="muted">
          {web ? hint : copy.webOff}
        </Text>
      </div>
      {web && <ShareNames shared={shared} />}
    </div>
  );
}
