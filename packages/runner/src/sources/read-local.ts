import { open, realpath } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { isSameOrInside, toPathPlatform } from "@learn-rig/contract/node";
import { MAX_SOURCE_BYTES, type ReadResult, readProblem } from "./types.js";

/**
 * Reads a file of a local source again (plan §6): its real path, symlinks resolved, must stay
 * inside the source's real root; it must be a regular file of at most 5 MiB, in UTF-8.
 */
export async function readLocalSource(
  root: string,
  path: string,
  maxBytes = MAX_SOURCE_BYTES,
): Promise<ReadResult> {
  if (isAbsolute(path) || path.includes("\0")) {
    return readProblem("outside_root", `${path} is not a path inside the source`);
  }
  const platform = toPathPlatform(process.platform);
  let realRoot: string;
  let real: string;
  try {
    realRoot = await realpath(root);
    real = await realpath(resolve(realRoot, path));
  } catch (cause) {
    return readProblem("not_found", `${path} cannot be read: ${(cause as Error).message}`);
  }
  if (!isSameOrInside(platform, real, realRoot) || real === realRoot) {
    return readProblem("outside_root", `${path} resolves outside the source's folder`);
  }
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(real, "r");
    const info = await handle.stat();
    if (!info.isFile()) {
      return readProblem("not_a_file", `${path} is not a regular file`);
    }
    if (info.size > maxBytes) {
      return readProblem("too_large", `${path} is larger than ${maxBytes} bytes`);
    }
    const bytes = await handle.readFile();
    if (bytes.byteLength > maxBytes) {
      return readProblem("too_large", `${path} is larger than ${maxBytes} bytes`);
    }
    try {
      return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
    } catch {
      return readProblem("not_utf8", `${path} is not UTF-8 text`);
    }
  } catch (cause) {
    return readProblem("failed", `${path} cannot be read: ${(cause as Error).message}`);
  } finally {
    await handle?.close();
  }
}
