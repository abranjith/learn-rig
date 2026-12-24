import { isThin, type PlannedSource as Source } from "@learn-rig/contract";
import { Button, Icon, safeHttpsUrl, Text } from "@learn-rig/ui";
import { sourceLabels } from "../../copy/lesson.js";
import { planCopy as copy } from "../../copy/plan.js";
import { usePlanEditing } from "./editing.js";
import { sourceId } from "./edits.js";

const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
// A page states a calendar date without a time zone.
const month = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function dateText({ published, openedAt }: Pick<Source, "published" | "openedAt">) {
  if (published !== undefined) return copy.updated(month.format(new Date(published)));
  const opened = new Date(openedAt);
  return Number.isNaN(opened.getTime()) ? undefined : copy.opened(day.format(opened));
}

/** One source a topic's lessons should use. What a page says about itself is only ever text. */
export function PlannedSource({ source, topic }: { source: Source; topic?: string }) {
  const editing = usePlanEditing();
  const { id, title, why, via } = source;
  const href = via.type === "web" ? safeHttpsUrl(via.url) : undefined;
  const facts = [
    sourceLabels.kinds[via.type],
    ...(href === undefined ? [] : [new URL(href).host]),
    dateText(source),
  ].filter((fact) => fact !== undefined);
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1 text-sm">
        {href === undefined ? (
          <span className="font-medium wrap-anywhere">{title}</span>
        ) : (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium wrap-anywhere text-accent underline underline-offset-2"
          >
            {title}
            <Icon name="external-link" size="sm" className="ml-1 inline" />
          </a>
        )}
        <Text size="sm" tone="muted" className="wrap-anywhere">
          {facts.join(" · ")}
        </Text>
        <Text size="sm" className="wrap-anywhere">
          {copy.why(why)}
        </Text>
        {source.bridge !== undefined ? (
          <Text size="sm" tone="muted">
            {copy.forComparison}
          </Text>
        ) : (
          isThin(source) && (
            <Text size="sm" tone="muted">
              {copy.thin}
            </Text>
          )
        )}
      </div>
      {editing && topic !== undefined && via.type === "web" && (
        <Button
          id={sourceId(topic, id)}
          variant="ghost"
          aria-label={copy.removeSource(title)}
          disabled={editing.disabled}
          onClick={() => editing.edit({ type: "remove-page", topic, url: via.url })}
        >
          {copy.remove}
        </Button>
      )}
    </div>
  );
}
