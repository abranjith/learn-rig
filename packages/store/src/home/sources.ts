import { realpath, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { isSameOrInside, isUncPath } from "@learn-rig/contract/node";
import type { Clock } from "../db/open.js";
import { pathKey } from "../discovery/discover.js";
import { type HomeContext, updateConfig } from "./config.js";

export type SourceFolder =
  | { readonly status: "ok"; readonly root: string }
  | { readonly status: "missing" }
  | { readonly status: "not_a_folder"; readonly root: string };

/** The real path of a folder with the learner's own documents. */
export async function resolveSourceFolder(path: string): Promise<SourceFolder> {
  const root = await realpath(path).catch(() => undefined);
  const info = root === undefined ? undefined : await stat(root).catch(() => undefined);
  if (root === undefined || info === undefined) return { status: "missing" };
  return info.isDirectory() ? { status: "ok", root } : { status: "not_a_folder", root };
}

export type AddedSourceFolder =
  /** `id` is the source's own: a folder that was there already keeps the one it has. */
  | { readonly status: "added" | "already_added"; readonly id: string; readonly root: string }
  | {
      readonly status:
        | "not_absolute"
        | "missing"
        | "not_a_folder"
        /** A whole drive, or a folder with learn-rig's own files, such as the user's folder. */
        | "too_wide"
        /** Another source has this id. */
        | "id_taken";
    };

/**
 * Adds a folder to the source registry for the app. An agent may read everything in it, so a
 * whole drive and a folder with learn-rig's private files in it are refused. An existing source is
 * never replaced, and the same folder is never added twice.
 */
export async function addSourceFolder(
  { home, platform }: HomeContext,
  input: { readonly id: string; readonly path: string },
  clock: Clock,
): Promise<AddedSourceFolder> {
  const { id, path } = input;
  const absolute = platform === "win32" ? /^[A-Za-z]:[\\/]/.test(path) : path.startsWith("/");
  if (!absolute) return { status: "not_absolute" };
  const folder = await resolveSourceFolder(path);
  if (folder.status !== "ok") return { status: folder.status };
  const { root } = folder;
  // A mapped drive can lead to a network path, which the registry doesn't take.
  if (platform === "win32" && isUncPath(root)) return { status: "not_absolute" };
  const homePath = await realpath(home.path);
  const isDrive = dirname(root) === root;
  if (
    isDrive ||
    isSameOrInside(platform, homePath, root) ||
    isSameOrInside(platform, root, homePath)
  )
    return { status: "too_wide" };

  let result = { status: "added", id, root } as AddedSourceFolder;
  await updateConfig(
    home.path,
    (config) => {
      const same = Object.entries(config.sources).find(
        ([, source]) =>
          source.type === "local" && pathKey(platform, source.root) === pathKey(platform, root),
      );
      if (same !== undefined) {
        result = { status: "already_added", id: same[0], root };
        return null;
      }
      if (Object.hasOwn(config.sources, id)) {
        result = { status: "id_taken" };
        return null;
      }
      const entry = { type: "local", root, addedAt: new Date(clock()).toISOString() } as const;
      return { ...config, sources: { ...config.sources, [id]: entry } };
    },
    platform,
  );
  return result;
}
