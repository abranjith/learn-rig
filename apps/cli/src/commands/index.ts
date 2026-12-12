import type { CommandRegistrar } from "../main.js";
import { registerValidate } from "./validate.js";

/** The commands `rig` ships with. */
export const defaultRegistrars: readonly CommandRegistrar[] = [registerValidate];
