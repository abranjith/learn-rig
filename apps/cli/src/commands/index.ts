import type { CommandRegistrar } from "../main.js";
import { registerAdd } from "./add.js";
import { registerApprove } from "./approve.js";
import { registerAssess } from "./assess.js";
import { registerAuthor } from "./author.js";
import { registerBridge } from "./bridge.js";
import { registerBuild } from "./build.js";
import { registerConfig } from "./config.js";
import { registerGrade } from "./grade.js";
import { registerNew } from "./new.js";
import { registerNext } from "./next.js";
import { registerPlan } from "./plan.js";
import { registerQuiz } from "./quiz.js";
import { registerRefresh } from "./refresh.js";
import { registerRemove } from "./remove.js";
import { registerResearch } from "./research.js";
import { registerRevert } from "./revert.js";
import { registerReview } from "./review.js";
import { registerRevise } from "./revise.js";
import { registerServe } from "./serve.js";
import { registerSources } from "./sources.js";
import { registerStatus } from "./status.js";
import { registerValidate } from "./validate.js";

/** The commands `rig` ships with. */
export const defaultRegistrars: readonly CommandRegistrar[] = [
  registerValidate,
  registerConfig,
  registerSources,
  registerAdd,
  registerRemove,
  registerServe,
  registerNew,
  registerPlan,
  registerResearch,
  registerReview,
  registerRevert,
  registerRevise,
  registerApprove,
  registerBridge,
  registerStatus,
  registerAuthor,
  registerQuiz,
  registerAssess,
  registerGrade,
  registerRefresh,
  registerBuild,
  registerNext,
];
