import { levelId, type SearchResult } from "@learn-rig/contract";
import * as paths from "../../routes/paths.js";

export function resultTarget(result: SearchResult[number]): string {
  const { rigUuid, nodeId, level, docType } = result;
  const path = paths.lesson(
    rigUuid,
    nodeId,
    (docType === "layer" || docType === "cheat_sheet") && level !== null
      ? levelId(level)
      : undefined,
  );
  if (docType === "bridge_entry") return `${path}#bridge`;
  if (docType === "cheat_sheet") return `${path}?panel=cheatsheet`;
  return path;
}
