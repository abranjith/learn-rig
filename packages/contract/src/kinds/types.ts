import type { z } from "zod";

interface KindBase {
  readonly id: string;
  /** Semver of the kind's schema; rigs require a range of it in `rig.yaml` `kinds`. */
  readonly version: string;
  /** Core kinds belong to the contract version and need no declaration. */
  readonly core: boolean;
  /** Domain-neutral authoring guidance that op skills include. */
  readonly guidance: string;
}

/** A content block kind, written as a Markdown directive (or plain Markdown for prose). */
export interface BlockKind extends KindBase {
  readonly category: "block";
  /** Schema of the directive's attributes. */
  readonly attributes: z.ZodType;
}

/** A practice item kind, written as an item in `practice.yaml`. */
export interface PracticeKind extends KindBase {
  readonly category: "practice";
  /** Schema of the item's `payload`. */
  readonly payload: z.ZodType;
  /** Whether items of this kind can enter spaced review. */
  readonly reviewable: boolean;
}

export type Kind = BlockKind | PracticeKind;
