import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Diagnostic, Manifest } from "@learn-rig/contract";
import { normalizeAbsolute } from "@learn-rig/contract/node";
import { type Config, type HomeContext, updateConfig } from "../home/config.js";
import { resolveLibrary } from "../home/paths.js";
import { discoverRigs, pathKey, readCandidate, realPathOrOriginal } from "./discover.js";

export type Registration =
  | { status: "registered"; path: string; manifest: Manifest; insideGitRepository: boolean }
  | { status: "already_found" | "already_registered"; path: string }
  | { status: "duplicate_uuid"; path: string; other: string; uuid: string }
  | { status: "not_a_rig"; path: string; message: string; diagnostics: readonly Diagnostic[] };

export type Unregistration =
  | { status: "unregistered"; path: string }
  | { status: "not_registered"; path: string; message: string };

/** A git worktree can have a .git file instead of a .git directory. */
export async function findGitDir(path: string): Promise<string | undefined> {
  for (let dir = path; ; dir = dirname(dir)) {
    const marker = join(dir, ".git");
    const info = await stat(marker).catch(() => undefined);
    if (info?.isFile() || info?.isDirectory()) return marker;
    if (dirname(dir) === dir) return undefined;
  }
}

export function currentLibrary(ctx: HomeContext, config: Config) {
  if (ctx.library.from === "env" || ctx.library.from === "flag") return ctx.library;
  return resolveLibrary({
    env: {},
    home: ctx.home.path,
    platform: ctx.platform,
    ...(config.library === undefined ? {} : { setting: config.library }),
  });
}

async function registeredPaths(ctx: HomeContext, config: Config) {
  return Promise.all(
    config.rigs.map(async (path) => pathKey(ctx.platform, await realPathOrOriginal(path))),
  );
}

export async function registerRig(ctx: HomeContext, path: string): Promise<Registration> {
  const absolute = normalizeAbsolute(ctx.platform, path);
  const candidate =
    absolute === undefined ? undefined : await readCandidate(absolute, "registered");
  const manifest = candidate?.manifest;
  if (!(candidate && manifest)) {
    return {
      status: "not_a_rig",
      path,
      message:
        absolute === undefined
          ? "rig path must be absolute"
          : (candidate?.problem ?? "folder has no rig.yaml"),
      diagnostics: candidate?.diagnostics ?? [],
    };
  }
  const real = candidate.path;
  const key = pathKey(ctx.platform, real);
  let result: Registration | undefined;
  await updateConfig(
    ctx.home.path,
    async (config) => {
      if ((await registeredPaths(ctx, config)).includes(key)) {
        result = { status: "already_registered", path: real };
        return null;
      }
      const library = currentLibrary(ctx, config);
      const found = await discoverRigs({ ...ctx, library }, config);
      const existing = found.rigs.find((other) => other.identity?.uuid === manifest.uuid);
      if (existing && pathKey(ctx.platform, existing.path) !== key) {
        result = {
          status: "duplicate_uuid",
          path: real,
          other: existing.path,
          uuid: manifest.uuid,
        };
        return null;
      }
      if (existing) {
        result = { status: "already_found", path: real };
        return null;
      }
      result = {
        status: "registered",
        path: real,
        manifest,
        insideGitRepository: (await findGitDir(real)) !== undefined,
      };
      return { ...config, rigs: [...config.rigs, real] };
    },
    ctx.platform,
  );
  if (result === undefined) throw new Error("registration did not produce a result");
  return result;
}

export async function unregisterRig(ctx: HomeContext, rigPath: string): Promise<Unregistration> {
  const path = await realPathOrOriginal(normalizeAbsolute(ctx.platform, rigPath) ?? rigPath);
  const key = pathKey(ctx.platform, path);
  let result: Unregistration | undefined;
  await updateConfig(
    ctx.home.path,
    async (config) => {
      const keys = await registeredPaths(ctx, config);
      const rigs = config.rigs.filter((_, index) => keys[index] !== key);
      if (rigs.length < config.rigs.length) {
        result = { status: "unregistered", path };
        return { ...config, rigs };
      }
      const found = await discoverRigs({ ...ctx, library: currentLibrary(ctx, config) }, config);
      const candidate = found.rigs.find((rig) => pathKey(ctx.platform, rig.path) === key);
      const source = candidate?.origin === "library" ? "the library" : "a rig root";
      const message = candidate?.root
        ? `${path} is found in ${source} (${candidate.root}), not registered; move the folder out of ${source} to stop listing it`
        : `${path} is not registered`;
      result = { status: "not_registered", path, message };
      return null;
    },
    ctx.platform,
  );
  if (result === undefined) throw new Error("unregistration did not produce a result");
  return result;
}
