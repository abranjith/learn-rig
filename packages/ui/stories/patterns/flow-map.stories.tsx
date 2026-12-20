import { useId, useState } from "react";
import { FlowMap, type FlowMapProps } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const legend = {
  new: "New",
  read: "Read",
  next: "Up next",
  challenge: "Challenge",
  hidden: "Hidden until you explore",
};
function Example({ dense = false, narrow = false }: { dense?: boolean; narrow?: boolean }) {
  const [selected, set] = useState("02");
  const panel = useId();
  const lanes: FlowMapProps["lanes"] = (["mint", "sky"] as const).map((tone, i) => ({
    id: String(i),
    tone,
    title: i ? "Practice" : "Getting started",
    progressText: "1 of 4 read",
    blocks: (["read", "new", "next", "hidden", "challenge"] as const).map((state, j) => {
      const title = ["First ideas", "Examples", "A closer look", "Hidden topic", "Review"][j] ?? "";
      return {
        id: String(i) + j,
        state,
        title,
        stateLabel: state === "hidden" ? "Explore to reveal" : legend[state],
        accessibleName:
          state === "hidden" ? "Hidden topic. Explore to reveal." : `${title}, ${legend[state]}`,
      };
    }),
  }));
  const connectors: FlowMapProps["connectors"] = lanes.flatMap((l) =>
    l.blocks.slice(1).map((b, i) => ({
      id: b.id,
      from: l.id + i,
      to: b.id,
      done: i === 0,
      kind: "sequence" as const,
      visibility: "always" as const,
    })),
  );
  for (let i = 0; i < (dense ? 12 : 1); i++)
    connectors.push({
      id: `p${i}`,
      from: `0${Math.floor(i / 4)}`,
      to: `1${i % 4}`,
      done: false,
      visibility: dense ? "focus" : "always",
      kind: "prerequisite",
    });
  return (
    <div className={narrow ? "w-72" : "w-full"}>
      <FlowMap
        lanes={lanes}
        selectedId={selected}
        connectors={connectors}
        label="Course map"
        panelId={panel}
        legend={legend}
        onSelect={set}
        onActivate={set}
        pathFor={(a, b) =>
          Math.abs(a.y - b.y) < 1
            ? `M${a.x + a.width} ${a.y + a.height / 2}H${b.x}`
            : `M${a.x + a.width / 2} ${a.y + a.height}V${(a.y + a.height + b.y) / 2}H${b.x + b.width / 2}V${b.y}`
        }
      />
      <div id={panel} />
    </div>
  );
}
const meta = { title: "Patterns/FlowMap", component: Example };
export default meta;
export const BlockStates = {};
export const Dense = { args: { dense: true } };
export const Narrow = { args: { narrow: true } };
export const Themes = themesStory(() => <Example />);
