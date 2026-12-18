import { collectionTierSchema, type RigMastery, rigMasterySchema } from "@learn-rig/contract";
import { useEffect, useState } from "react";
/** Freeze the comparison for the duration of a visit, including Strict Mode re-renders. */
export function useSeenTiers(uuid: string, tiers: RigMastery["tiers"]) {
  const key = `learn-rig:collection-seen:${uuid}`;
  const [previous] = useState(() => {
    try {
      return rigMasterySchema.shape.tiers.parse(JSON.parse(localStorage.getItem(key) ?? "null"));
    } catch {
      return undefined;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(tiers));
    } catch {
      /* Browser storage is optional. */
    }
  }, [key, tiers]);
  const rank = collectionTierSchema.options;
  return (id: string) =>
    previous !== undefined &&
    rank.indexOf(tiers[id] ?? "none") > rank.indexOf(previous[id] ?? "none");
}
