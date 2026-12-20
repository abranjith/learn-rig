import { createHash } from "node:crypto";
import { z } from "zod";

export const skillName = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
export const repositoryUrl = z.string().regex(/^https:\/\/github\.com\/[\w-]+\/[\w.-]+\.git$/);
export const commitSha = z.string().regex(/^[a-f0-9]{40}$/);
const relativePath = z.string().regex(/^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^\\/]+(?:\/[^\\/]+)*$/);
export const lockSchema = z.strictObject({
  lockVersion: z.literal(1),
  skills: z.record(
    skillName,
    z.strictObject({
      repository: repositoryUrl,
      path: relativePath,
      commit: commitSha,
      version: z.string().min(1),
      files: z.record(relativePath, z.string().regex(/^[a-f0-9]{64}$/)),
    }),
  ),
});
export type Lock = z.infer<typeof lockSchema>;
export type Files = Map<string, Uint8Array>;
export type Library = Map<string, Files>;
export function hashBytes(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}
export function serializeLock(lock: Lock) {
  return `${JSON.stringify(
    lockSchema.parse(lock),
    (_, value) =>
      value && typeof value === "object"
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, value[k]]),
          )
        : value,
    2,
  )}\n`;
}
export function compareToLock(entry: Lock["skills"][string], files: Files) {
  const problems: { path: string; kind: "missing" | "extra" | "changed" }[] = [];
  for (const path of Object.keys(entry.files))
    if (!files.has(path)) problems.push({ kind: "missing", path });
  for (const [path, bytes] of files) {
    if (!Object.hasOwn(entry.files, path)) problems.push({ kind: "extra", path });
    else if (hashBytes(bytes) !== entry.files[path]) problems.push({ kind: "changed", path });
  }
  return problems;
}
