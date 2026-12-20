import { type ReactNode, useId } from "react";
import { Button } from "../components/button.tsx";
import { Icon } from "../icons/icon.tsx";
import type { IconName } from "../icons/registry.ts";
import { cn } from "../lib/cn.ts";

// ---------------------------------------------------------------------------------------------
// Callout

export type CalloutType = "note" | "tip" | "warning";

const CALLOUT_STYLE: Readonly<Record<CalloutType, { fill: string; icon: IconName; mark: string }>> =
  {
    note: { fill: "bg-info-subtle", icon: "info", mark: "text-info" },
    tip: { fill: "bg-success-subtle", icon: "hunch", mark: "text-success" },
    warning: { fill: "bg-warning-subtle", icon: "warning", mark: "text-warning" },
  };

export const DEFAULT_CALLOUT_TITLES: Readonly<Record<CalloutType, string>> = {
  note: "Note",
  tip: "Tip",
  warning: "Warning",
};

export interface CalloutProps {
  /** Matches the contract's callout `type` attribute. */
  readonly type: CalloutType;
  readonly title?: ReactNode;
  readonly children?: ReactNode;
}

/** A note, tip or warning inside a beat: tinted fill, intent icon, body text in `fg`. */
export function Callout({ type, title, children }: CalloutProps) {
  const style = CALLOUT_STYLE[type];
  return (
    <aside
      className={cn("flex gap-3 rounded-lg p-4 text-fg", style.fill)}
      data-pattern="callout"
      data-type={type}
    >
      <Icon name={style.icon} className={cn("mt-0.5", style.mark)} />
      <div className="flex flex-col gap-1">
        <p className="font-semibold">{title ?? DEFAULT_CALLOUT_TITLES[type]}</p>
        <div>{children}</div>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------------------------
// The generic "familiar → concept" shape behind analogies and bridges (plan §7).

export interface MappingRow {
  readonly id: string;
  readonly familiar: ReactNode;
  readonly concept: ReactNode;
  /** Citation markers for the row (bridge rows cite sources). */
  readonly citations?: ReactNode;
  readonly reportable?: boolean;
}

export interface FalseFriend {
  readonly term?: ReactNode;
  readonly note: ReactNode;
}

export interface MappingLabels {
  readonly whereItBreaks: string;
  readonly falseFriends: string;
  readonly sources: string;
  readonly reportIssue: string;
}

export const DEFAULT_MAPPING_LABELS: MappingLabels = {
  whereItBreaks: "Where this breaks",
  falseFriends: "False friends",
  sources: "Sources",
  reportIssue: "Report a problem",
};

export interface MappingCalloutProps {
  readonly variant: "analogy" | "bridge";
  readonly heading: ReactNode;
  /** Column header for the familiar side (e.g. the thing the learner already knows). */
  readonly familiarLabel: ReactNode;
  /** Column header for the concept side. */
  readonly conceptLabel: ReactNode;
  readonly rows?: readonly MappingRow[];
  readonly falseFriends?: readonly FalseFriend[];
  /** Required: an analogy or bridge must say where it stops holding. */
  readonly whereItBreaks: ReactNode;
  readonly onReportIssue?: (rowId: string) => void;
  readonly showReportLabel?: boolean;
  readonly labels?: Partial<MappingLabels>;
  readonly children?: ReactNode;
}

function MappingCallout({
  variant,
  heading,
  familiarLabel,
  conceptLabel,
  rows,
  falseFriends,
  whereItBreaks,
  onReportIssue,
  showReportLabel = false,
  labels,
  children,
}: MappingCalloutProps) {
  const text = { ...DEFAULT_MAPPING_LABELS, ...labels };
  const headingId = useId();
  const hasCitations = rows?.some((row) => row.citations !== undefined) ?? false;
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-lg border bg-surface p-4 text-fg"
      data-pattern={variant}
    >
      <h3 id={headingId} className="flex items-center gap-2 font-semibold">
        <Icon name={variant} className="text-accent" />
        {heading}
      </h3>
      {children === undefined ? null : <div>{children}</div>}
      {rows === undefined || rows.length === 0 ? null : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-strong">
                <th scope="col" className="py-2 pr-3 font-semibold">
                  {familiarLabel}
                </th>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  {conceptLabel}
                </th>
                {hasCitations ? (
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    {text.sources}
                  </th>
                ) : null}
                {onReportIssue === undefined ? null : (
                  <th scope="col" className="py-2">
                    <span className="sr-only">{text.reportIssue}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const rowHeaderId = `${headingId}-${row.id}`;
                return (
                  <tr key={row.id} className="border-b last:border-b-0" data-row={row.id}>
                    <th id={rowHeaderId} scope="row" className="py-2 pr-3 align-top font-medium">
                      {row.familiar}
                    </th>
                    <td className="py-2 pr-3 align-top">{row.concept}</td>
                    {hasCitations ? <td className="py-2 pr-3 align-top">{row.citations}</td> : null}
                    {onReportIssue === undefined ? null : (
                      <td className="py-2 align-top">
                        {row.reportable !== false && (
                          <Button
                            variant="ghost"
                            size={showReportLabel ? "sm" : "icon-sm"}
                            aria-label={text.reportIssue}
                            aria-describedby={rowHeaderId}
                            onClick={() => onReportIssue(row.id)}
                          >
                            <Icon name="flag" size="sm" />
                            {showReportLabel && text.reportIssue}
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {falseFriends === undefined || falseFriends.length === 0 ? null : (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold">{text.falseFriends}</p>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            {falseFriends.map((friend, position) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: false friends are static, ordered content
              <li key={position}>
                {friend.term != null && (
                  <>
                    <span className="font-medium">{friend.term}</span>:{" "}
                  </>
                )}
                {friend.note}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex gap-2 rounded-md bg-warning-subtle p-3" data-part="where-it-breaks">
        <Icon name="warning" size="sm" className="mt-0.5 text-warning" />
        <div className="flex flex-col gap-1 text-sm">
          <p className="font-semibold">{text.whereItBreaks}</p>
          <div>{whereItBreaks}</div>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Analogy and Bridge

export interface AnalogyProps
  extends Omit<MappingCalloutProps, "variant" | "heading" | "familiarLabel" | "conceptLabel"> {
  /** The everyday thing the concept is compared with. */
  readonly familiar: ReactNode;
  /** The concept being explained. */
  readonly concept: ReactNode;
  readonly heading?: ReactNode;
}

/** An everyday-life analogy inside a beat. "Where this breaks" is always shown. */
export function Analogy({ familiar, concept, heading, ...rest }: AnalogyProps) {
  return (
    <MappingCallout
      variant="analogy"
      heading={heading ?? <>Think of it like… {familiar}</>}
      familiarLabel={familiar}
      conceptLabel={concept}
      {...rest}
    />
  );
}

export interface BridgeProps
  extends Omit<MappingCalloutProps, "variant" | "heading" | "familiarLabel" | "conceptLabel"> {
  /** The bridge's label from the rig manifest: the prior knowledge it maps from. */
  readonly bridgeLabel: ReactNode;
  /** Column header for the concept side, e.g. the rig's subject. */
  readonly conceptLabel: ReactNode;
  readonly heading?: ReactNode;
}

/** A bridge overlay: maps prior knowledge onto the concept, row by row, with sources. */
export function Bridge({ bridgeLabel, conceptLabel, heading, ...rest }: BridgeProps) {
  return (
    <MappingCallout
      variant="bridge"
      heading={heading ?? <>Compare with {bridgeLabel}</>}
      familiarLabel={bridgeLabel}
      conceptLabel={conceptLabel}
      {...rest}
    />
  );
}
