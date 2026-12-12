import type { Dirent } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { type Diagnostic, ROOT_FIELD, warning } from "../diagnostics.js";
import { MAX_RIG_FILES, type RigFileEntry, type RigReader } from "../reader.js";
import { RIG_MANIFEST_FILE } from "../version.js";

/** Folders a rig reader never descends into. */
const SKIPPED_DIRS: ReadonlySet<string> = new Set([".git", "node_modules"]);

function toRigPath(root: string, absolute: string): string {
  return relative(root, absolute).split(sep).join("/");
}

function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/**
 * Reads a rig from a folder. Reads are confined to the rig folder by real path: a file or link
 * that resolves outside it is skipped with a warning, and symlinked folders are not followed.
 */
export async function createFsReader(rigDir: string): Promise<RigReader> {
  const root = await realpath(rigDir);
  return {
    async list() {
      const files: RigFileEntry[] = [];
      const diagnostics: Diagnostic[] = [];
      let truncated = false;
      const walk = async (dir: string): Promise<void> => {
        let entries: Dirent[];
        try {
          entries = await readdir(dir, { withFileTypes: true });
        } catch (cause) {
          throw new Error(`cannot read folder ${dir}`, { cause });
        }
        entries.sort((a, b) => (a.name < b.name ? -1 : 1));
        for (const entry of entries) {
          if (truncated) {
            return;
          }
          const full = join(dir, entry.name);
          const rigPath = toRigPath(root, full);
          if (entry.isDirectory()) {
            if (!SKIPPED_DIRS.has(entry.name)) {
              await walk(full);
            }
            continue;
          }
          if (entry.isSymbolicLink()) {
            let target: string;
            try {
              target = await realpath(full);
            } catch {
              diagnostics.push(
                warning("file.link.broken", rigPath, ROOT_FIELD, "broken link; ignored"),
              );
              continue;
            }
            if (!isInside(root, target)) {
              diagnostics.push(
                warning(
                  "file.outside-rig",
                  rigPath,
                  ROOT_FIELD,
                  "this link points outside the rig folder and is ignored",
                ),
              );
              continue;
            }
            const info = await stat(target);
            if (info.isDirectory()) {
              diagnostics.push(
                warning(
                  "file.link.folder",
                  rigPath,
                  ROOT_FIELD,
                  "linked folders are not followed; ignored",
                ),
              );
              continue;
            }
            files.push({ path: rigPath, size: info.size });
          } else if (entry.isFile()) {
            files.push({ path: rigPath, size: (await stat(full)).size });
          }
          if (files.length > MAX_RIG_FILES) {
            truncated = true;
            files.pop();
            diagnostics.push(
              warning(
                "rig.too-many-files",
                ".",
                ROOT_FIELD,
                `the rig has more than ${MAX_RIG_FILES} files; the rest are ignored`,
              ),
            );
          }
        }
      };
      await walk(root);
      return { files, diagnostics };
    },
    async read(path) {
      if (path.includes("\\") || isAbsolute(path) || path.split("/").includes("..")) {
        throw new Error(`refusing to read ${path}: not a rig-relative path`);
      }
      const target = await realpath(join(root, ...path.split("/")));
      if (!isInside(root, target)) {
        throw new Error(`refusing to read ${path}: it resolves outside the rig folder`);
      }
      return readFile(target, "utf8");
    },
  };
}

/**
 * The rig folder for a path naming a rig folder or its manifest, or undefined. It does not walk
 * up: a rig is always named explicitly.
 */
export async function findRigRoot(path: string): Promise<string | undefined> {
  let info: Awaited<ReturnType<typeof stat>>;
  try {
    info = await stat(path);
  } catch {
    return undefined;
  }
  if (info.isFile()) {
    return basename(path) === RIG_MANIFEST_FILE ? dirname(path) : undefined;
  }
  if (!info.isDirectory()) {
    return undefined;
  }
  try {
    return (await stat(join(path, RIG_MANIFEST_FILE))).isFile() ? path : undefined;
  } catch {
    return undefined;
  }
}
