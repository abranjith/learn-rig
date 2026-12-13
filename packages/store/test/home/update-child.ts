// Child process for the concurrency test: adds one root to config.json under the config lock.
// Usage: node --conditions=@learn-rig/source --import <register-ts.mjs> update-child.ts <home> <root> <count>
import { updateConfig } from "../../src/index.ts";

const [home, prefix, count] = process.argv.slice(2);
if (home === undefined || prefix === undefined || count === undefined) {
  throw new Error("usage: update-child.ts <home> <root-prefix> <count>");
}
for (let index = 0; index < Number(count); index += 1) {
  await updateConfig(home, (config) => ({
    ...config,
    roots: [...config.roots, `${prefix}-${index}`],
  }));
}
