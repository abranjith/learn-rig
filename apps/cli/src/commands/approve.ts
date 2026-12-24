import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  applyChangeSet,
  CURRICULUM_FILE,
  type Manifest,
  previewUpdate,
  type Rig,
} from "@learn-rig/contract";
import { type ApproveReport, approveOp, type UnreadablePage } from "@learn-rig/runner";
import type { Command } from "commander";
import { loadRigAt } from "../course-text.js";
import { formatChanges, formatOutline, formatProposals, unifiedDiff } from "../curriculum-print.js";
import type { CliIo } from "../main.js";
import { addOpOptions, type OpFlags, runOpCommand } from "../op-command.js";
import { plain } from "../plan-print.js";

const list = (heading: string, lines: readonly string[]) =>
  lines.length === 0 ? "" : `${heading}\n${lines.join("\n")}\n`;

/** What approval did to the sites, and which topics of an approved course still have no source. */
function formatReport({ addedSites, withoutSource }: ApproveReport): string {
  return [
    list(
      "Lessons may now read these sites, each with the sites below it:",
      addedSites.map((site) => `  ${plain(site)}`),
    ),
    list("Note: these topics have no source yet:", withoutSource.map(plainEnd)),
  ].join("");
}

const plainEnd = (line: string) => `  ${plain(line)}`;

/** Every page that didn't open, why, and how to go on. */
function formatUnreadable(pages: readonly UnreadablePage[], rig: Rig): string {
  const update = rig.curriculum?.pendingChangeSet !== undefined;
  const titles = new Map(
    [rig, ...(update ? [previewUpdate(rig).after] : [])].flatMap(({ curriculum }) =>
      (curriculum?.tracks ?? []).flatMap(({ nodes }) => nodes.map((n) => [n.id, n.title] as const)),
    ),
  );
  if (update) {
    return [
      "cannot approve yet; these pages could not be opened:",
      ...pages.map(
        ({ url, topics, message }) =>
          `  ${plain(url)} for ${topics.map((id) => `"${plain(titles.get(id) ?? id)}" (${id})`).join(", ")}: ${plain(message)}`,
      ),
      `Remove a page with rig plan edit ${rig.manifest.id} --remove-page <topic>=<address>, or run rig approve again to try once more.`,
    ].join("\n");
  }
  return [
    "The course was not approved, because these planned pages didn't open:",
    ...pages.flatMap(({ url, topics, message }) => [
      `  ${plain(url)}`,
      `    for ${topics.map((id) => `"${plain(titles.get(id) ?? id)}"`).join(", ")}: ${plain(message)}`,
      ...topics.map((id) => `    rig plan edit ${rig.manifest.id} --remove-page "${id}=${url}"`),
    ]),
    "Remove these pages with the commands above, or run rig approve again to try them once more.",
  ].join("\n");
}

/** The command that starts the rig's first phase. */
export function nextStep(manifest: Manifest, rigArg: string): string {
  const phase = manifest.phases[0];
  if (phase === undefined) {
    return `rig author ${rigArg} --level L0`;
  }
  const parts = [`rig ${phase.op} ${rigArg}`];
  if (phase.args.level !== undefined) {
    parts.push(`--level ${phase.args.level}`);
  }
  if (phase.args.what !== undefined) {
    parts.push(`--what ${phase.args.what}`);
  }
  if (phase.args.tracks?.length === 1) {
    parts.push(`--track ${phase.args.tracks[0]}`);
  }
  return `${parts.join(" ")}   (first phase: ${phase.title})`;
}

/** `rig approve <rig>`: approves the proposed topic list, or applies its pending change set. */
export function registerApprove(program: Command, io: CliIo): void {
  const cmd = program
    .command("approve")
    .description(
      "approve a proposed plan with the sites it uses, or apply its pending changes and the sites that wait, in one commit",
    )
    .argument("<rig>", "rig folder or id");
  addOpOptions(cmd, { agent: false, shell: io.env.LEARN_RIG_SHELL_JOB === "1" }).action(
    async (rigArg: string, flags: OpFlags) => {
      let before: Rig | undefined;
      let beforeText: string | undefined;
      await runOpCommand(io, approveOp, rigArg, {}, flags, {
        emptyMessage: "the curriculum is already approved; nothing to approve",
        async beforeRun(rigDir) {
          before = await loadRigAt(rigDir);
          beforeText = await readFile(join(rigDir, CURRICULUM_FILE), "utf8").catch(() => undefined);
        },
        async afterDryRun() {
          const curriculum = before?.curriculum;
          if (curriculum?.pendingChangeSet === undefined || beforeText === undefined) {
            return undefined;
          }
          const applied = applyChangeSet(beforeText, curriculum);
          return applied.diagnostics.length > 0
            ? undefined
            : unifiedDiff(CURRICULUM_FILE, beforeText, applied.text);
        },
        async afterResult(rigDir, result) {
          const report = result.planReport as ApproveReport;
          if (report.unreadable !== undefined && before !== undefined) {
            return formatUnreadable(report.unreadable, before);
          }
          if (result.exitCode !== 0) {
            return undefined;
          }
          const sites = formatReport(report);
          const after = await loadRigAt(rigDir);
          const changeSet = before?.curriculum?.pendingChangeSet;
          if (changeSet !== undefined && beforeText !== undefined && before?.curriculum) {
            const { renames } = applyChangeSet(beforeText, before.curriculum);
            const moved = renames.map(
              (rename) => `  moved nodes/${rename.from}/ to nodes/${rename.to}/\n`,
            );
            const next = changeSet.changes.some(({ type }) => type === "add-phase")
              ? `Next: rig build ${rigArg} writes the new parts.`
              : "";
            return `Applied the change set ("${plain(changeSet.note)}"):\n${formatChanges(changeSet.changes)}${moved.join("")}${sites}${next}`.trimEnd();
          }
          if (before?.curriculum?.status === "approved") {
            return sites.trimEnd();
          }
          if (after?.curriculum === undefined) {
            return undefined;
          }
          return [
            formatOutline(after.curriculum, "Approved topic list"),
            formatProposals(after.proposals),
            sites,
            `Next: ${nextStep(after.manifest, rigArg)}`,
          ]
            .filter((part) => part !== "")
            .join("\n");
        },
      });
    },
  );
}
