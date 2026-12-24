import type { CoursePlan } from "@learn-rig/contract";
import { AppendixSection, Text } from "@learn-rig/ui";
import { planCopy as copy } from "../../copy/plan.js";

export function LeftOut({ items }: { items: CoursePlan["leftOut"] }) {
  if (items.length === 0) return null;
  return (
    <AppendixSection icon="info" tone="neutral" title={copy.leftOut} hint={copy.leftOutHint}>
      <ul className="space-y-3">
        {items.map(({ title, why }) => (
          <li key={title}>
            <strong className="wrap-anywhere">{title}</strong>
            <Text size="sm" tone="muted" className="wrap-anywhere">
              {why}
            </Text>
          </li>
        ))}
      </ul>
    </AppendixSection>
  );
}
