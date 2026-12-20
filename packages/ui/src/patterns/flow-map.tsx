import { type KeyboardEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";
import type { HighlightTone } from "../tokens/registry.ts";

const icons = {
  new: "circle",
  read: "check-circle",
  next: "arrow-right",
  challenge: "trophy",
  hidden: "sparkles",
} as const;
type State = keyof typeof icons;
const shapes = {
  new: "border border-border-strong bg-surface",
  read: "border-2 border-fg bg-surface",
  next: "bg-on-highlight text-hl-yellow",
  challenge: "border-2 border-dashed border-fg bg-hl-yellow-soft",
  hidden: "border-2 border-dashed border-hl-mint-ink bg-hl-mint-soft",
};
const tones = {
  yellow: "bg-hl-yellow-soft",
  mint: "bg-hl-mint-soft",
  sky: "bg-hl-sky-soft",
  lilac: "bg-hl-lilac-soft",
  coral: "bg-hl-coral-soft",
};
interface Block {
  id: string;
  title: string;
  stateLabel: string;
  accessibleName: string;
  state: State;
}
interface Lane {
  id: string;
  title: string;
  progressText: string;
  tone: HighlightTone;
  blocks: Block[];
}
interface Edge {
  id: string;
  from: string;
  to: string;
  kind: "sequence" | "prerequisite";
  done: boolean;
  visibility: "always" | "focus";
}
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
type Legend = Record<State, string>;
export interface FlowMapProps {
  label: string;
  lanes: Lane[];
  connectors: Edge[];
  selectedId?: string;
  panelId: string;
  onSelect: (id: string) => void;
  onActivate: (id: string, keyboard: boolean) => void;
  legend: Legend;
  pathFor: (from: Box, to: Box, kind: Edge["kind"]) => string;
}
export function FlowShape({ state }: { state: State }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-grid shrink-0 place-items-center rounded-md size-6", shapes[state])}
    >
      <Icon name={icons[state]} size="sm" />
    </span>
  );
}
export function FlowLegend({ legend }: { legend: Legend }) {
  return (
    <ul className="flex flex-wrap gap-3 text-sm">
      {(Object.keys(icons) as State[]).map((state) => (
        <li key={state} className="flex items-center gap-1">
          <FlowShape state={state} />
          {legend[state]}
        </li>
      ))}
    </ul>
  );
}
function useRovingBlocks({ lanes, selectedId, onSelect, onActivate }: FlowMapProps) {
  const root = useRef<HTMLElement>(null);
  const order = lanes.flatMap((l) => l.blocks);
  function keyDown(e: KeyboardEvent<HTMLButtonElement>, lane: Lane, b: Block) {
    const index = order.indexOf(b);
    let next: Block | undefined;
    switch (e.key) {
      case "Enter":
      case " ":
        e.preventDefault();
        onSelect(b.id);
        onActivate(b.id, true);
        return;
      case "Home":
        next = lane.blocks[0];
        break;
      case "End":
        next = lane.blocks.at(-1);
        break;
      case "ArrowRight":
        next = order[index + 1];
        break;
      case "ArrowLeft":
        next = order[index - 1];
        break;
      case "ArrowUp":
      case "ArrowDown": {
        const dir = e.key === "ArrowUp" ? -1 : 1;
        const rect = e.currentTarget.getBoundingClientRect();
        if (!rect.width) {
          const row = lanes[lanes.indexOf(lane) + dir]?.blocks;
          next = row?.[lane.blocks.indexOf(b)] ?? row?.at(-1);
          break;
        }
        let bestY = Infinity,
          bestX = Infinity;
        root.current?.querySelectorAll("[data-topic]").forEach((el, i) => {
          const r = el.getBoundingClientRect();
          const y = dir * (r.top - rect.top),
            x = Math.abs(r.left + r.width / 2 - rect.left - rect.width / 2);
          if (y > 4 && (y < bestY - 4 || (Math.abs(y - bestY) <= 4 && x < bestX))) {
            bestY = y;
            bestX = x;
            next = order[i];
          }
        });
        break;
      }
      default:
        return;
    }
    e.preventDefault();
    if (next) {
      onSelect(next.id);
      root.current
        ?.querySelectorAll<HTMLButtonElement>("[data-topic]")
        [order.indexOf(next)]?.focus();
    }
  }
  return { root, keyDown, current: selectedId ?? order[0]?.id };
}
function FlowConnectors({
  edges,
  boxes,
  pathFor,
}: {
  edges: Edge[];
  boxes: Map<string, Box>;
  pathFor: FlowMapProps["pathFor"];
}) {
  const marker = useId();
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
    >
      <defs>
        <marker id={marker} markerWidth="5" markerHeight="5" refX="5" refY="2.5" orient="auto">
          <path d="M0 0 L5 2.5 L0 5 Z" fill="context-stroke" />
        </marker>
      </defs>
      {edges.map((edge) => {
        const a = boxes.get(edge.from),
          b = boxes.get(edge.to);
        if (!a || !b) return null;
        const dashed = edge.kind === "prerequisite";
        const path = pathFor(a, b, edge.kind);
        const mask = `${marker}-${edge.from.length}-${edge.from}-${edge.to}`;
        return (
          <g key={edge.id}>
            {dashed && (
              <mask
                id={mask}
                maskUnits="userSpaceOnUse"
                x="0"
                y="0"
                width="100%"
                height="100%"
                style={{ maskType: "alpha" }}
              >
                <path
                  d={path}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="12"
                  pathLength="1"
                  strokeDasharray="1"
                  className="animate-draw"
                />
              </mask>
            )}
            <path
              mask={dashed ? `url(#${mask})` : undefined}
              d={path}
              className={cn(
                !dashed && "animate-draw",
                edge.done ? "stroke-fg" : "stroke-border-strong",
              )}
              fill="none"
              strokeWidth="2"
              pathLength="1"
              strokeDasharray={dashed ? "0.045 0.028" : "1"}
              markerEnd={`url(#${marker})`}
            />
          </g>
        );
      })}
    </svg>
  );
}
function FlowBlock({
  block: b,
  current,
  panelId,
  events,
}: {
  block: Block;
  current: boolean;
  panelId: string;
  events: React.ButtonHTMLAttributes<HTMLButtonElement>;
}) {
  return (
    <button
      type="button"
      {...events}
      data-topic={b.id}
      tabIndex={current ? 0 : -1}
      aria-current={current || undefined}
      aria-controls={panelId}
      aria-label={b.accessibleName}
      className={cn(
        "lr-block motion-fast relative z-10 flex size-full min-h-24 items-start gap-2 rounded-xl p-3 text-left",
        shapes[b.state],
        current && "outline-2 outline-offset-2 outline-ring",
        b.state === "next" && "animate-pulse-once",
      )}
    >
      <Icon
        name={icons[b.state]}
        className={cn("shrink-0", b.state === "read" && "text-hl-mint-ink")}
      />
      <span className="min-w-0 wrap-anywhere">
        <strong className="block text-balance">{b.title}</strong>{" "}
        <span className="text-sm">{b.stateLabel}</span>
      </span>
    </button>
  );
}
function FlowLane({ lane, children }: { lane: Lane; children: React.ReactNode }) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className={cn("relative rounded-2xl p-4", tones[lane.tone])}>
      <header className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={heading} className="font-display text-xl font-bold">
          {lane.title}
        </h3>
        <span className="text-sm text-fg-muted">{lane.progressText}</span>
      </header>
      {children}
    </section>
  );
}
export function FlowMap(props: FlowMapProps) {
  const { root, keyDown, current } = useRovingBlocks(props);
  const { lanes, connectors, pathFor, onSelect, onActivate } = props;
  const [hover, setHover] = useState<string>();
  const [focus, setFocus] = useState<string>();
  const [boxes, setBoxes] = useState(new Map<string, Box>());
  useLayoutEffect(() => {
    const map = root.current;
    if (!map || !lanes.length) return;
    let active = true;
    function measure() {
      if (!active || !map) return;
      const bounds = map.getBoundingClientRect();
      const next = new Map<string, Box>();
      for (const el of map.querySelectorAll<HTMLElement>("[data-topic]")) {
        const rect = el.getBoundingClientRect();
        const lane = el.closest("section")?.getBoundingClientRect() ?? bounds;
        const id = el.dataset.topic ?? "";
        next.set(id, {
          x: rect.left - bounds.left,
          y: rect.top - bounds.top,
          width: rect.width,
          height: rect.height,
        });
        next.set(`:${id}`, {
          x: rect.left - lane.left,
          y: rect.top - lane.top,
          width: rect.width,
          height: rect.height,
        });
      }
      setBoxes(next);
    }
    measure();
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : undefined;
    observer?.observe(map);
    document.fonts?.ready.then(measure);
    return () => {
      active = false;
      observer?.disconnect();
    };
  }, [root, lanes]);
  const ends = [hover, focus, current];
  const cross = connectors.filter(
    (e) =>
      e.kind === "prerequisite" &&
      (e.visibility === "always" || ends.includes(e.from) || ends.includes(e.to)),
  );
  return (
    <section
      ref={root}
      aria-label={props.label}
      className="relative isolate space-y-5 [container-type:inline-size]"
    >
      {lanes.map((lane) => {
        const ids = new Set(lane.blocks.map((b) => b.id));
        const edges = connectors
          .filter((e) => e.kind === "sequence" && ids.has(e.from))
          .map((e) => ({ ...e, from: `:${e.from}`, to: `:${e.to}` }));
        return (
          <FlowLane lane={lane} key={lane.id}>
            <FlowConnectors edges={edges} boxes={boxes} pathFor={pathFor} />
            <ol className="lr-flow-grid">
              {lane.blocks.map((b) => (
                <li key={b.id}>
                  <FlowBlock
                    block={b}
                    current={current === b.id}
                    panelId={props.panelId}
                    events={{
                      onClick: () => {
                        onSelect(b.id);
                        onActivate(b.id, false);
                      },
                      onKeyDown: (e) => keyDown(e, lane, b),
                      onMouseEnter: () => setHover(b.id),
                      onMouseLeave: () => setHover(undefined),
                      onFocus: () => setFocus(b.id),
                      onBlur: () => setFocus(undefined),
                    }}
                  />
                </li>
              ))}
            </ol>
          </FlowLane>
        );
      })}
      <FlowConnectors edges={cross} boxes={boxes} pathFor={pathFor} />
      <FlowLegend legend={props.legend} />
    </section>
  );
}
