import { MAX_CONTENT_ID_LENGTH } from "@learn-rig/contract";

export { MAX_SLUG_LENGTH, toContentId, withSuffix } from "@learn-rig/contract";

/** Keeps task ids valid for long curriculum ids without truncation collisions. */
export function scopedTaskId(prefix: string, node: string, ordinal: number, suffix = ""): string {
  const id = `${prefix}-${node}${suffix}`;
  return id.length <= MAX_CONTENT_ID_LENGTH ? id : `long-${prefix}-${ordinal}${suffix}`;
}
