import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  createMemoryReader,
  type Diagnostic,
  type GateContext,
  type LoadResult,
  loadRig,
  validateRig,
} from "../../src/index.js";
import { createFsReader } from "../../src/node/index.js";

export type RigFiles = Record<string, string>;

/** Absolute path of a paper rig in `fixtures/rigs/`. */
export function paperRigDir(name: string): string {
  return fileURLToPath(new URL(`../../../../fixtures/rigs/${name}/`, import.meta.url));
}

const cache = new Map<string, RigFiles>();

/** All files of a paper rig, as a fresh in-memory copy that a test may change. */
export async function paperRigFiles(name: string): Promise<RigFiles> {
  let files = cache.get(name);
  if (files === undefined) {
    const reader = await createFsReader(paperRigDir(name));
    const listing = await reader.list();
    files = {};
    for (const entry of listing.files) {
      files[entry.path] = await reader.read(entry.path);
    }
    cache.set(name, files);
  }
  return { ...files };
}

/** Replaces text in one file; fails loudly if the text is not there, so tests can't pass vacuously. */
export function edit(files: RigFiles, path: string, from: string | RegExp, to: string): RigFiles {
  const text = files[path];
  if (text === undefined) {
    throw new Error(`no file ${path}`);
  }
  const next = text.replace(from, to);
  if (next === text) {
    throw new Error(`edit of ${path} changed nothing (looked for ${String(from)})`);
  }
  return { ...files, [path]: next };
}

/** aws-mini as it was before Rig Contract 1.3: no planned sources, requests or research notes. */
export function withoutResearch(files: RigFiles): RigFiles {
  const { "research.yaml": _research, ...rest } = files;
  return Object.fromEntries(
    Object.entries(rest).map(([path, text]) => [
      path,
      path.endsWith("/sources.yaml") ? text.replace(/^(?:planned|requests):[\s\S]*$/m, "") : text,
    ]),
  );
}

let update: string | undefined;

/** aws-mini with the waiting update of `fixtures/updates/aws-mini.yaml` (Rig Contract 1.4). */
export function withUpdate(files: RigFiles, contract = "^1.4.0"): RigFiles {
  update ??= readFileSync(
    fileURLToPath(new URL("../../../../fixtures/updates/aws-mini.yaml", import.meta.url)),
    "utf8",
  ).replaceAll("\r\n", "\n");
  return {
    ...files,
    "curriculum.yaml": `${files["curriculum.yaml"]}${update}`,
    "rig.yaml": (files["rig.yaml"] ?? "").replace(/^contract: .*$/m, `contract: ${contract}`),
  };
}

export interface Checked {
  readonly result: LoadResult;
  /** Loader and gate diagnostics together. */
  readonly diagnostics: Diagnostic[];
}

/** Loads files from memory and runs every gate. */
export async function check(files: RigFiles, context: GateContext = {}): Promise<Checked> {
  const result = await loadRig(createMemoryReader(files));
  const diagnostics = [...result.diagnostics];
  if (result.rig !== undefined) {
    diagnostics.push(...validateRig(result.rig, context));
  }
  return { result, diagnostics };
}

/** Diagnostics with a given code. */
export function withCode(diagnostics: readonly Diagnostic[], code: string): Diagnostic[] {
  return diagnostics.filter((d) => d.code === code);
}

export function errorsOf(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return diagnostics.filter((d) => d.severity === "error");
}
