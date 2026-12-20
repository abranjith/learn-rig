import { expect, it } from "vitest";
import { hashBytes, lockSchema, serializeLock } from "./lock.ts";

const hash = hashBytes(Buffer.from("abc"));
const item = {
  repository: "https://github.com/a/b.git",
  path: "a",
  version: "1",
  commit: "a".repeat(40),
  files: { b: hash, a: hash },
};
const lock = { lockVersion: 1 as const, skills: { b: item, a: item } };
it("hashes bytes and sorts nested keys", () => {
  expect(hash).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  expect(serializeLock(lock)).toEqual(
    serializeLock({ ...lock, skills: { a: { ...item, files: { a: hash, b: hash } }, b: item } }),
  );
  expect(lockSchema.safeParse({ ...lock, lockVersion: 2 }).success).toBe(false);
});
it.each([
  { commit: "abc" },
  { repository: "http://github.com/a/b.git" },
  { files: { a: "z".repeat(64) } },
  { path: "../escape" },
])("rejects %j", (bad) =>
  expect(lockSchema.safeParse({ ...lock, skills: { a: { ...item, ...bad } } }).success).toBe(false),
);
