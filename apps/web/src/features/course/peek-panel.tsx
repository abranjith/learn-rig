import { Badge, Button, IconButton } from "@learn-rig/ui";
import { Link } from "react-router";
import { mapCopy as copy } from "../../copy/map.js";
import { useViewTransitions } from "../shell/use-view-transitions.js";
import type { peekModel } from "./peek.js";
export function PeekPanel({
  model: m,
  secondary = false,
  close,
}: {
  model: ReturnType<typeof peekModel>;
  secondary?: boolean;
  close?: (() => void) | undefined;
}) {
  const viewTransition = useViewTransitions();
  return (
    <div className="space-y-4 overflow-y-auto p-5">
      <div className="flex items-center justify-between text-sm text-fg-muted">
        {m.chapter}
        {close && <IconButton icon="close" tooltip={false} label={copy.close} onClick={close} />}
      </div>
      <h2 id="peek-title" tabIndex={-1} className="font-display text-2xl font-bold text-balance">
        {m.title}
      </h2>
      <Badge tone={m.tone}>{m.status}</Badge>
      {m.summary && <p>{m.summary}</p>}
      {m.depths.length > 0 && (
        <div className="rounded-lg bg-surface-sunken p-3 text-sm">
          <strong>{copy.depth}</strong>
          <ul className="space-y-1">
            {m.depths.map((d) => (
              <li key={d.label}>
                {d.target ? (
                  <Link to={d.target} viewTransition={viewTransition} className="underline">
                    {d.label}
                  </Link>
                ) : (
                  copy.missing(d.label)
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {m.buildsOn.length > 0 && (
        <div className="text-sm">
          <strong>{copy.builds}</strong>
          <p>{m.buildsOn.join(", ")}</p>
        </div>
      )}
      {m.cta ? (
        <Button asChild variant={secondary ? "outline" : "primary"} className="w-full">
          <Link id="peek-action" to={m.cta.target} viewTransition={viewTransition}>
            {m.cta.label}
          </Link>
        </Button>
      ) : (
        <p>{m.message}</p>
      )}
    </div>
  );
}
