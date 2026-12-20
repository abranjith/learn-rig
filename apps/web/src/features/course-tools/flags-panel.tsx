import { type Flag, levelId } from "@learn-rig/contract";
import { Badge, Button, Card, CardContent, formatRelative, Heading, Text } from "@learn-rig/ui";
import { Link } from "react-router";
import { useDismissFlag, useFlags } from "../../api/queries.js";
import { courseCopy } from "../../copy/course.js";
import { questionName, rowName, stepName, terms } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";
import type { AvailableRig } from "../course/types.js";
import { ErrorView } from "../shell/error-view.js";

const reasonLabels = {
  incorrect: courseCopy.incorrect,
  outdated: courseCopy.outdated,
  unclear: courseCopy.unclear,
  source_mismatch: courseCopy.sourceMismatch,
  other: courseCopy.other,
};

function targetLabel({ target, position }: Flag) {
  switch (target.type) {
    case "beat":
      return stepName(position ?? target.blockId);
    case "bridge_row":
      return rowName(position ?? target.blockId);
    case "question":
    case "bridge_question":
      return questionName(target.itemId);
  }
}

export function FlagsPanel({ rig }: { rig: AvailableRig }) {
  const query = useFlags(rig.uuid);
  const dismiss = useDismissFlag(rig.uuid);
  if (query.isError) return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  const count = query.data?.reduce((total, group) => total + group.flags.length, 0) ?? 0;
  if (!count) return null;
  return (
    <section className="space-y-4">
      <Heading level={2}>
        {courseCopy.reports}
        {count})
      </Heading>
      {dismiss.error && <ErrorView error={dismiss.error} />}
      {query.data?.map((group) => {
        const level = group.level === null ? undefined : levelId(group.level);
        const label =
          group.bridgeId === null
            ? (rig.manifest.levels.find(({ id }) => id === level)?.label ?? terms.depth)
            : (rig.manifest.bridges.find(({ id }) => id === group.bridgeId)?.label ??
              group.bridgeId);
        const path =
          paths.lesson(rig.uuid, group.nodeId, level) + (group.bridgeId ? "#bridge" : "");
        return (
          <Card key={`${group.nodeId}/${group.bridgeId ?? level}`}>
            <CardContent className="space-y-2">
              <Heading level={3}>
                <Link className="underline" to={path}>
                  {group.nodeTitle} · {label}
                </Link>
              </Heading>
              <ul className="divide-y divide-border">
                {group.flags.map((flag) => (
                  <li
                    key={flag.id}
                    className="flex flex-wrap items-start justify-between gap-2 py-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Text as="span" size="sm">
                          {targetLabel(flag)}
                        </Text>
                        <Badge tone="warning">{reasonLabels[flag.reason]}</Badge>
                        <Text
                          as="time"
                          dateTime={new Date(flag.createdAt).toISOString()}
                          size="sm"
                          tone="muted"
                        >
                          {formatRelative(new Date(flag.createdAt), new Date())}
                        </Text>
                      </div>
                      {flag.subject && <Text className="break-words">{flag.subject}</Text>}
                      {flag.note && (
                        <Text className="break-words whitespace-pre-wrap">{flag.note}</Text>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={dismiss.isPending}
                      onClick={() => dismiss.mutate(flag.id)}
                    >
                      {courseCopy.dismiss}
                    </Button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}
