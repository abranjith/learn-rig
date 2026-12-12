import type { Diagnostic } from "./diagnostics.js";

/** Largest file the loader reads, in bytes. Bigger files are reported and skipped. */
export const MAX_FILE_BYTES = 1024 * 1024;

/** Most files a rig may contain. A reader stops listing after this many. */
export const MAX_RIG_FILES = 20_000;

/** A file in a rig, by rig-relative path with forward slashes. */
export interface RigFileEntry {
  readonly path: string;
  readonly size: number;
}

/** What a reader found, plus anything it skipped and why. */
export interface RigListing {
  readonly files: readonly RigFileEntry[];
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Reads one rig's files. The loader only sees rig-relative paths, so a rig works the same
 * from a folder, a git commit or memory, wherever it lives.
 */
export interface RigReader {
  list(): Promise<RigListing>;
  /** Reads a listed file as UTF-8. */
  read(path: string): Promise<string>;
}

/** The byte length of a string encoded as UTF-8. */
export function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** A reader over an in-memory map of rig-relative paths to contents (tests, previews). */
export function createMemoryReader(files: Readonly<Record<string, string>>): RigReader {
  const entries = Object.entries(files)
    .map(([path, text]) => ({ path, size: utf8Length(text) }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
  return {
    list: async () => ({ files: entries, diagnostics: [] }),
    read: async (path) => {
      const text = files[path];
      if (text === undefined) {
        throw new Error(`no such file in rig: ${path}`);
      }
      return text;
    },
  };
}
