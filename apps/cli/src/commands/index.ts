import type { CommandRegistrar } from "../main.js";
import { registerApprove } from "./approve.js";
import { registerAuthor } from "./author.js";
import { registerBridge } from "./bridge.js";
import { registerConfig } from "./config.js";
import { registerNew } from "./new.js";
import { registerNext } from "./next.js";
import { registerRevert } from "./revert.js";
import { registerReview } from "./review.js";
import { registerRevise } from "./revise.js";
import { registerSources } from "./sources.js";
import { registerStatus } from "./status.js";
import { registerValidate } from "./validate.js";

/** The commands `rig` ships with. */
export const defaultRegistrars: readonly CommandRegistrar[] = [
  registerValidate,
  registerConfig,
  registerSources,
  registerNew,
  registerReview,
  registerRevert,
  registerRevise,
  registerApprove,
  registerBridge,
  registerStatus,
  registerAuthor,
  registerNext,
];
