import type { CoursePlan } from "@learn-rig/contract";
import { AppendixSection, Button, Heading, Input, Label, Text } from "@learn-rig/ui";
import { type ReactNode, useId, useState } from "react";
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

type Site = CoursePlan["siteAccess"][number];

/** More sites than this are folded away, with a filter. */
const MAX_OPEN = 5;

function SiteRow({
  plan,
  access: { site, state, topics, citedBy },
}: {
  plan: CoursePlan;
  access: Site;
}) {
  const depthOf = (level: string) => depthLabels(plan, [level])[0];
  const cited = editBlocked({ type: "block-site", site }, plan) === "cited";
  const waiting = state === "waiting";
  return (
    <Row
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
            shortList(citedBy.map(({ title, level }) => taskLabel(title, title, depthOf(level)))),
          )}
        </Text>
      )}
    </Row>
  );
}

function SiteList({ plan, sites }: { plan: CoursePlan; sites: readonly Site[] }) {
  return (
    <ul className="divide-y divide-border">
      {sites.map((access) => (
        <SiteRow key={access.site} plan={plan} access={access} />
      ))}
    </ul>
  );
}

/** A long list of sites that need nothing from the learner, folded away. */
function FoldedSites({ plan, sites }: { plan: CoursePlan; sites: readonly Site[] }) {
  const id = useId();
  const [text, setText] = useState("");
  const wanted = text.trim().toLowerCase();
  const found = sites.filter(({ site }) => site.toLowerCase().includes(wanted));
  return (
    <AppendixSection
      icon="source"
      tone="neutral"
      title={copy.siteCount(sites.length)}
      hint={copy.siteCountHint}
    >
      <div className="space-y-2">
        <Label htmlFor={id}>{copy.findSite}</Label>
        <Input
          id={id}
          type="search"
          autoComplete="off"
          className="h-11 max-w-sm"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Text role="status" size="sm" tone="muted">
          {found.length === 0 ? copy.noSiteFound : copy.siteCount(found.length)}
        </Text>
      </div>
      <SiteList plan={plan} sites={found} />
    </AppendixSection>
  );
}

export function Sites({ plan }: { plan: CoursePlan }) {
  const sites = plan.siteAccess.toSorted((a, b) => b.topics - a.topics);
  const fold = sites.length > MAX_OPEN;
  // Sites that wait for an answer always stay in sight.
  const shown = fold ? sites.filter(({ state }) => state === "waiting") : sites;
  const folded = fold ? sites.filter(({ state }) => state !== "waiting") : [];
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
          {shown.length > 0 && <SiteList plan={plan} sites={shown} />}
          {folded.length > 0 && <FoldedSites plan={plan} sites={folded} />}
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
