/** Package name, exported so dependants can prove the workspace link resolves. */
export const packageName = "@learn-rig/server";
export * from "./app.js";
export * from "./jobs/argv.js";
export type { PtyFactory, PtyProcess } from "./jobs/pty.js";
export type { RigCommand } from "./jobs/runner.js";
export * from "./server.js";
