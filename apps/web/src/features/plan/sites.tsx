import type { CoursePlan } from "@learn-rig/contract";
import { Button, Heading, Text } from "@learn-rig/ui";
import type { ReactNode } from "react";
import { taskLabel } from "../../copy/activity.js";
import { planCopy as copy } from "../../copy/plan.js";
import { depthLabels } from "./chapter-list.js";
import { usePlanEditing } from "./editing.js";
import { editBlocked, type PlanEditIntent, SECTION, siteId } from "./edits.js";
import { shortList } from "./short-list.js";

function EditButton({
  id,
  text,
  name,
  intent,
}: {
  id?: string;
  text: string;
  name: string;
  intent: PlanEditIntent;
}) {
  const editing = usePlanEditing();
  if (!editing) return null;
  return (
    <Button
      {...(id === undefined ? {} : { id })}
      variant="outline"
      aria-label={name}
      disabled={editing.disabled}
      onClick={() => editing.edit(intent)}
    >
      {text}
    </Button>
  );
}
export const Block = ({ site, id }: { site: string; id?: string }) => (
  <EditButton
    {...(id === undefined ? {} : { id })}
    text={copy.block}
    name={copy.blockSite(site)}
    intent={{ type: "block-site", site }}
  />
);
const Allow = ({ site, id }: { site: string; id?: string }) => (
  <EditButton
    {...(id === undefined ? {} : { id })}
    text={copy.allow}
    name={copy.allowSite(site)}
    intent={{ type: "allow-site", site }}
  />
);

export function Row({
  name,
  children,
  actions,
}: {
  name: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div className="min-w-0 flex-[1_1_12rem]">
        <span className="font-medium wrap-anywhere">{name}</span>
        {children}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </li>
  );
}

export function Sites({ plan }: { plan: CoursePlan }) {
  const sites = plan.siteAccess.toSorted((a, b) => b.topics - a.topics);
  const depthOf = (level: string) => depthLabels(plan, [level])[0];
  return (
    <section aria-labelledby={SECTION.sites} className="space-y-3">
      <Heading level={2} id={SECTION.sites} tabIndex={-1}>
        {copy.sites}
      </Heading>
      {sites.length === 0 ? (
        <Text>{copy.noSites}</Text>
      ) : (
        <>
          <Text tone="muted">
            {plan.webAccess === "provided" ? copy.sitesHintPrivate : copy.sitesHint}
          </Text>
          <ul className="divide-y divide-border">
            {sites.map(({ site, state, topics, citedBy }) => {
              const cited = editBlocked({ type: "block-site", site }, plan) === "cited";
              const waiting = state === "waiting";
              return (
                <Row
                  key={site}
                  name={site}
                  actions={
                    (waiting || !cited) && (
                      <>
                        {waiting && <Allow site={site} />}
                        {!cited && <Block site={site} id={siteId(site)} />}
                      </>
                    )
                  }
                >
                  <Text size="sm" tone="muted">
                    {[copy.usedBy(topics), ...(waiting ? [copy.waitingSite] : [])].join(" · ")}
                  </Text>
                  {cited && (
                    <Text size="sm" tone="muted" className="wrap-anywhere">
                      {copy.siteCited(
                        shortList(
                          citedBy.map(({ title, level }) =>
                            taskLabel(title, title, depthOf(level)),
                          ),
                        ),
                      )}
                    </Text>
                  )}
                </Row>
              );
            })}
          </ul>
        </>
      )}
      {plan.avoid.length > 0 && (
        <div>
          <Heading level={3}>{copy.blockedSites}</Heading>
          <ul className="divide-y divide-border">
            {plan.avoid.map((site) => (
              <Row key={site} name={site} actions={<Allow site={site} id={siteId(site)} />} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
