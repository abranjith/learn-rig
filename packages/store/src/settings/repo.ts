import type { Settings, SettingsPatch } from "@learn-rig/contract";
import { and, eq } from "drizzle-orm";
import type { Clock, LearnerDatabase } from "../db/open.js";
import { idxBridge, learnerSetting, rig, rigPreference } from "../db/schema.js";

export function activeBridges({ db }: LearnerDatabase): Map<string, string | null> {
  const rows = db
    .select({ uuid: rigPreference.rigUuid, bridgeId: idxBridge.bridgeId })
    .from(rigPreference)
    .leftJoin(
      idxBridge,
      and(
        eq(rigPreference.rigUuid, idxBridge.rigUuid),
        eq(rigPreference.activeBridgeId, idxBridge.bridgeId),
      ),
    )
    .all();
  return new Map(rows.map(({ uuid, bridgeId }) => [uuid, bridgeId]));
}

export function readSettings(database: LearnerDatabase): Settings {
  const settings = database.db.select().from(learnerSetting).where(eq(learnerSetting.id, 1)).get();
  if (!settings) throw new Error("learner settings row is missing");
  return {
    theme: settings.theme,
    calmMode: settings.isCalmMode,
    dayStartsAtHour: settings.dayStartsAtHour,
    lessonMode: settings.lessonMode,
    rigs: Object.fromEntries(
      [...activeBridges(database)].map(([uuid, activeBridge]) => [uuid, { activeBridge }]),
    ),
  };
}

export function patchSettings(
  database: LearnerDatabase,
  patch: SettingsPatch,
  clock: Clock,
): { ok: true; settings: Settings } | { ok: false; uuid: string; bridgeId: string | null } {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const changes = Object.entries(patch.rigs ?? {});
    for (const [uuid, { activeBridge }] of changes) {
      const existing = db.select({ uuid: rig.uuid }).from(rig).where(eq(rig.uuid, uuid)).get();
      const bridge =
        activeBridge !== null &&
        db
          .select({ id: idxBridge.bridgeId })
          .from(idxBridge)
          .where(and(eq(idxBridge.rigUuid, uuid), eq(idxBridge.bridgeId, activeBridge)))
          .get();
      if (!existing || (activeBridge !== null && !bridge))
        return { ok: false, uuid, bridgeId: activeBridge } as const;
    }
    const now = new Date(clock());
    db.update(learnerSetting)
      .set({
        theme: patch.theme,
        isCalmMode: patch.calmMode,
        dayStartsAtHour: patch.dayStartsAtHour,
        lessonMode: patch.lessonMode,
        updatedAt: now,
      })
      .where(eq(learnerSetting.id, 1))
      .run();
    for (const [uuid, { activeBridge }] of changes)
      db.insert(rigPreference)
        .values({
          rigUuid: uuid,
          activeBridgeId: activeBridge,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: rigPreference.rigUuid,
          set: { activeBridgeId: activeBridge, updatedAt: now },
        })
        .run();
    return { ok: true, settings: readSettings(database) } as const;
  })();
}
