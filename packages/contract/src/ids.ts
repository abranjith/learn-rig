import semver from "semver";
import { z } from "zod";

/** Grammar of every content id: lowercase words joined by single hyphens. Never a path or URL. */
export const CONTENT_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Longest content id (data_model.md: content-id check). */
export const MAX_CONTENT_ID_LENGTH = 128;

/** Longest rig human id (data_model.md: `rig.human_id`). */
export const MAX_HUMAN_ID_LENGTH = 64;

const ID_MESSAGE =
  "must be lowercase letters and digits joined by single hyphens (for example `my-id-2`)";

/** A track, node, practice item, bridge, beat, row, source record, phase or proposal id. */
export const contentIdSchema = z
  .string()
  .min(1)
  .max(MAX_CONTENT_ID_LENGTH)
  .regex(CONTENT_ID_PATTERN, { message: `id ${ID_MESSAGE}` });

/** A rig's human id: the slug used on the command line. */
export const humanIdSchema = z
  .string()
  .min(1)
  .max(MAX_HUMAN_ID_LENGTH)
  .regex(CONTENT_ID_PATTERN, { message: `rig id ${ID_MESSAGE}` });

/** A lowercase canonical UUID: the rig's permanent identity. */
export const rigUuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, {
    message: "uuid must be a lowercase canonical UUID",
  });

/** Most depth levels a rig may declare (plan §7). */
export const MAX_LEVELS = 5;

/** A depth level as written in files and on the command line: `L0` … `L4`. */
export const levelIdSchema = z
  .string()
  .regex(/^L[0-4]$/, { message: "level must be one of L0, L1, L2, L3, L4" });

/** Converts `L2` to 2. Returns undefined for anything that is not a level id. */
export function levelIndex(levelId: string): number | undefined {
  const match = /^L([0-4])$/.exec(levelId);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/** Converts 2 to `L2`. */
export function levelId(index: number): string {
  return `L${index}`;
}

/** Format of every content hash. */
export const CONTENT_HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;

export const contentHashSchema = z.string().regex(CONTENT_HASH_PATTERN, {
  message: "hash must be `sha256:` followed by 64 lowercase hex digits",
});

/** A job id: a ULID (data_model.md: job id). */
export const ulidSchema = z
  .string()
  .regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, { message: "job id must be a 26-character ULID" });

/** A bare lowercase hostname: no scheme, port, path, user info or wildcard. */
export const HOSTNAME_PATTERN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const hostnameSchema = z.string().regex(HOSTNAME_PATTERN, {
  message: "domain must be a bare lowercase hostname such as `docs.example.com`",
});

/** An ISO-8601 UTC timestamp, such as `2026-12-11T09:30:00Z`. */
export const timestampSchema = z.iso.datetime({ offset: false });

/** A semver range such as `^1.0.0`. */
export const semverRangeSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((value) => semver.validRange(value) !== null, {
    message: "must be a semver range such as `^1.0.0`",
  });

/** Most starting pages a rig names (Rig Contract 1.1). */
export const MAX_START_PAGES = 20;

/** Why a starting page URL is not acceptable, or undefined when it is. */
export function startPageProblem(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "must be a URL";
  }
  if (url.protocol !== "https:") {
    return "must be an https URL";
  }
  if (url.hash !== "" || value.includes("#")) {
    return "must not have a fragment (`#…`)";
  }
  if (url.username !== "" || url.password !== "") {
    return "must not hold credentials";
  }
  if (url.port !== "") {
    return "must use the default https port";
  }
  return undefined;
}

/**
 * A starting page (Rig Contract 1.1): an https URL with no fragment, no credentials and no port
 * other than 443. A place to begin reading, never a citation.
 */
export const startPageSchema = z
  .string()
  .max(2000)
  .superRefine((value, ctx) => {
    const problem = startPageProblem(value);
    if (problem !== undefined) {
      ctx.addIssue({ code: "custom", message: `a starting page ${problem}` });
    }
  });

/** The starting pages of a rig: unique, at most 20. */
export const startPagesSchema = z
  .array(startPageSchema)
  .max(MAX_START_PAGES)
  .refine((pages) => new Set(pages).size === pages.length, {
    message: "starting pages must be unique",
  });
