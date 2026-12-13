import type { CommandRegistrar } from "../main.js";
import { registerConfig } from "./config.js";
import { registerRevert } from "./revert.js";
import { registerReview } from "./review.js";
import { registerSources } from "./sources.js";
import { registerValidate } from "./validate.js";

/** The commands `rig` ships with. */
export const defaultRegistrars: readonly CommandRegistrar[] = [
  registerValidate,
  registerConfig,
  registerSources,
  registerReview,
  registerRevert,
];
