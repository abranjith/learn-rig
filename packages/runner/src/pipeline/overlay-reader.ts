import { type RigFileEntry, type RigReader, utf8Length } from "@learn-rig/contract";

/**
 * The rig as it would be after a task: a base (the rig at HEAD, or nothing for a new rig) with
 * the task's writes applied (`null` deletes). The gates run on this, before anything is copied
 * into the rig.
 */
export function createOverlayReader(
  base: RigReader | undefined,
  writes: Readonly<Record<string, string | null>>,
): RigReader {
  return {
    async list() {
      const listing = base === undefined ? { files: [], diagnostics: [] } : await base.list();
      const files = new Map<string, RigFileEntry>();
      for (const entry of listing.files) {
        files.set(entry.path, entry);
      }
      for (const [path, content] of Object.entries(writes)) {
        if (content === null) {
          files.delete(path);
        } else {
          files.set(path, { path, size: utf8Length(content) });
        }
      }
      return {
        files: [...files.values()].sort((a, b) => (a.path < b.path ? -1 : 1)),
        diagnostics: listing.diagnostics,
      };
    },
    async read(path) {
      const written = writes[path];
      if (typeof written === "string") {
        return written;
      }
      if (written === null || base === undefined) {
        throw new Error(`no such file in rig: ${path}`);
      }
      return base.read(path);
    },
  };
}
