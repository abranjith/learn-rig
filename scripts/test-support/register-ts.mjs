// Lets a child `node` process run this repository's TypeScript source in tests: Node strips the
// types, and this hook maps the `./x.js` imports the source uses to the `./x.ts` files on disk.
// Run with: node --conditions=@learn-rig/source --import <this file> <script.ts>
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const relative = specifier.startsWith(".") || specifier.startsWith("file:");
      if (relative && specifier.endsWith(".js")) {
        return nextResolve(`${specifier.slice(0, -3)}.ts`, context);
      }
      throw error;
    }
  },
});
