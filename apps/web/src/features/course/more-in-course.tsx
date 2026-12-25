import { AppendixSection, Icon } from "@learn-rig/ui";
import { Link } from "react-router";
import { useArena, useFlags, useMastery } from "../../api/queries.js";
import { challengesCopy } from "../../copy/challenges.js";
import { cli } from "../../copy/cli.js";
import { courseCopy as copy } from "../../copy/course.js";
import { gameCopy } from "../../copy/game.js";
import { depthLabel, terms } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";
import { useGameChrome } from "../game/use-game-chrome.js";
import type { AvailableRig } from "./types.js";

export function MoreInCourse({ rig }: { rig: AvailableRig }) {
  const { uuid, manifest, coverage, problems } = rig;
  const arena = useArena(uuid);
  const tiers = useMastery(uuid).data?.tierCounts;
  const game = useGameChrome();
  const reports = useFlags(uuid).data?.reduce((n, g) => n + g.flags.length, 0) ?? 0;
  const issues = problems.errors + problems.warnings;
  const totals = Object.values(coverage.totals.levels);
  const written = totals.reduce((n, l) => n + l.written, 0);
  const checked = totals.reduce((n, l) => n + l.reviewed, 0);
  const card =
    "flex items-start gap-3 rounded-xl border border-border bg-surface p-4 hover:border-border-strong";
  return (
    <section aria-label={copy.more} className="space-y-3">
      <h2 className="font-display text-xl font-bold">{copy.more}</h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] items-start gap-4">
        {arena.isSuccess && arena.data.tracks.some((t) => t.scenarios.length > 0) && (
          <Link data-testid="arena-card" className={card} to={paths.challenges(uuid)}>
            <span className="rounded-lg bg-hl-yellow-soft p-2">
              <Icon name="trophy" />
            </span>
            <span>
              <strong>{challengesCopy.challenges}</strong>
              <span className="block text-sm text-fg-muted">
                {copy.graded(
                  arena.data.counts.passed,
                  arena.data.counts.bosses,
                  manifest.mentor.name,
                )}
              </span>
            </span>
          </Link>
        )}
        {game && tiers && (
          <Link className={card} to={paths.stickers(uuid)}>
            <span className="rounded-lg bg-hl-coral-soft p-2">
              <Icon name="card" />
            </span>
            <span>
              <strong>{gameCopy.stickerBook}</strong>
              <span className="block text-sm text-fg-muted">
                {copy.stickers(tiers.bronze + tiers.silver + tiers.gold + tiers.foil)}
              </span>
            </span>
          </Link>
        )}
        <AppendixSection icon="info" tone="neutral" title={copy.about} hint={copy.aboutHint}>
          <ul className="space-y-2 text-sm">
            <li>{manifest.citations === "required" ? copy.required : copy.optional}</li>
            <li>
              {rig.curriculum.status === "approved" && !rig.hasPendingChangeSet
                ? terms.planApproved
                : terms.planReady}
              .
            </li>
            {written > 0 && <li>{copy.checked(checked, written)}</li>}
            <li>
              {copy.depths(
                manifest.levels.map((_, i) => depthLabel(manifest.levels, i)).join(", "),
              )}
            </li>
            <li>{copy.coachStyle(manifest.mentor.name, manifest.mentor.voice)}</li>
            {rig.contractVersion && <li>{copy.version(rig.contractVersion)}</li>}
            <li>
              {cli.courseId} <code>{rig.id}</code>.
            </li>
            {(reports > 0 || issues > 0) && (
              <li>
                <Link className="underline" to={paths.courseTools(uuid)}>
                  {copy.issues(reports, issues)}
                </Link>
              </li>
            )}
            <li>
              <Link className="underline" to={paths.courseTools(uuid)}>
                {copy.openTools}
              </Link>
            </li>
          </ul>
        </AppendixSection>
      </div>
    </section>
  );
}
