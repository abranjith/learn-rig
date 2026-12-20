import type { CSSProperties, ReactNode } from "react";
export interface XpRingProps {
  value: number;
  label: string;
  children: ReactNode;
}
export function XpRing({ value, label, children }: XpRingProps) {
  return (
    <div
      role="img"
      aria-label={label}
      data-pattern="xp-ring"
      className="relative grid aspect-square w-full max-w-52 place-items-center [&_svg]:max-w-full"
    >
      <svg
        className="absolute inset-0 size-full -rotate-90"
        aria-hidden="true"
        viewBox="0 0 100 100"
        fill="none"
        strokeWidth="4"
      >
        <circle cx="50" cy="50" r="47" stroke="var(--lr-border)" />
        <circle
          cx="50"
          cy="50"
          r="47"
          pathLength="100"
          className="lr-ring"
          stroke="var(--lr-fg)"
          strokeLinecap="round"
          style={{ "--lr-xp-ring": Math.max(0, Math.min(1, value || 0)) } as CSSProperties}
        />
      </svg>
      <div className="grid w-4/5 place-items-center [&_svg]:h-auto">{children}</div>
    </div>
  );
}
