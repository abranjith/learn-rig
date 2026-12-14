import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";
import type { AgentEventDraft } from "../../src/agent/types.js";
import { usageEvent, type Workspace } from "./test-ops.js";

/** The runner's real op skills (`new`, `revise`). */
export const SKILLS_DIR = fileURLToPath(new URL("../../skills/", import.meta.url));

export const DESIGN_PROFILE = {
  title: "Knots for beginners",
  description: "The knots every beginner needs.",
  levels: [
    { label: "Overview", guidance: "The core idea.", wordBudget: 250 },
    { label: "Practice", guidance: "Step by step.", wordBudget: 600 },
  ],
  mentor: { name: "Rowan", voice: "Patient and brief." },
  boss: { flavor: "Tie each knot from memory." },
  phases: [{ id: "l0-all", title: "Overview of every topic", op: "author", args: { level: "L0" } }],
};

export const DESIGN_CURRICULUM = [
  "status: proposed",
  "tracks:",
  "  - id: basics",
  "    title: Basics",
  "    nodes:",
  "      - id: basics-overview",
  "        title: Basics at a glance",
  "        role: overview",
  "      - id: overhand",
  "        title: The overhand knot",
  "        summary: The simplest stopper knot.",
  "      - id: figure-eight",
  "        title: The figure-eight knot",
  "        summary: A stopper that is easy to untie.",
  "        requires: [overhand]",
  "      - id: basics-boss",
  "        title: Basics review",
  "        role: boss",
  "",
].join("\n");

export const DESIGN_PROPOSAL = [
  "---",
  "id: rope-drill",
  "title: Rope drill",
  "category: practice",
  "status: accepted",
  "created: 2020-01-01",
  "---",
  "",
  "## Need",
  "",
  "Timed tying.",
  "",
  "## Example",
  "",
  "Tie it in ten seconds.",
  "",
  "## Why existing kinds fall short",
  "",
  "No kind times the learner.",
  "",
].join("\n");

export interface Design {
  /** Changes to the parsed rig.yaml before it is written. */
  readonly manifest?: (doc: ReturnType<typeof parseDocument>) => void;
  readonly curriculum?: string;
  readonly files?: Readonly<Record<string, string>>;
}

/** Writes a Designer's output into the workspace, the way a real agent completes the skeleton. */
export function design(ws: Workspace, options: Design = {}): AgentEventDraft[] {
  const doc = parseDocument(ws.read("rig.yaml"));
  for (const [key, value] of Object.entries(DESIGN_PROFILE)) {
    doc.set(key, value);
  }
  doc.setIn(["learner", "persona"], "A curious beginner.");
  options.manifest?.(doc);
  ws.write("rig.yaml", doc.toString());
  ws.write("curriculum.yaml", options.curriculum ?? DESIGN_CURRICULUM);
  for (const [path, text] of Object.entries(options.files ?? {})) {
    mkdirSync(join(ws.dir, path, ".."), { recursive: true });
    ws.write(path, text);
  }
  return [usageEvent(0.2)];
}
