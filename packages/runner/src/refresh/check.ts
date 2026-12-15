import { addAbortListener } from "node:events";
import { canonicalJson, type SourceVia } from "@learn-rig/contract";
import pLimit from "p-limit";
import { hashSourceText } from "../sources/normalize.js";
import { normalizeVia, readVia, type SourceReaders } from "../sources/record.js";
import type { ReadProblem } from "../sources/types.js";
import type { CitedRecord } from "./cited.js";

interface RecordIdentity {
  readonly node: string;
  readonly recordId: string;
  readonly via: SourceVia;
  readonly fetchedAt: string;
}

export type SourceCheck = RecordIdentity &
  (
    | { readonly result: "unchanged" | "changed"; readonly hash: string }
    | { readonly result: "unreadable"; readonly problem: ReadProblem }
  );

export interface CheckSourcesInput {
  readonly cited: readonly CitedRecord[];
  readonly readers: SourceReaders;
  readonly signal?: AbortSignal | undefined;
}

/** Replays each distinct read once, with at most four reads in flight. */
export async function checkSources({
  cited,
  readers,
  signal,
}: CheckSourcesInput): Promise<SourceCheck[]> {
  signal?.throwIfAborted();
  const limit = pLimit(4);
  const reads = new Map<string, Promise<{ hash: string } | { problem: ReadProblem }>>();
  const pending = Promise.all(
    cited.map(async ({ node, record }): Promise<SourceCheck> => {
      const via = normalizeVia(record.via);
      const key = canonicalJson(via.type === "web" ? { type: "web", url: via.url } : via);
      let read = reads.get(key);
      if (read === undefined) {
        read = limit(async () => {
          signal?.throwIfAborted();
          try {
            const result = await readVia(via, readers);
            return "problem" in result ? result : { hash: await hashSourceText(result.text) };
          } catch (cause) {
            signal?.throwIfAborted();
            return {
              problem: {
                code: "failed",
                message: cause instanceof Error ? cause.message : String(cause),
              },
            };
          }
        });
        reads.set(key, read);
      }
      const result = await read;
      signal?.throwIfAborted();
      const identity = { node, recordId: record.id, via: record.via, fetchedAt: record.fetchedAt };
      if ("problem" in result)
        return { ...identity, result: "unreadable", problem: result.problem };
      return {
        ...identity,
        result: record.hash === result.hash ? "unchanged" : "changed",
        hash: result.hash,
      };
    }),
  );
  if (signal === undefined) return pending;
  let listener: Disposable | undefined;
  try {
    const aborted = new Promise<never>((_resolve, reject) => {
      listener = addAbortListener(signal, () => reject(signal.reason));
    });
    return await Promise.race([pending, aborted]);
  } finally {
    listener?.[Symbol.dispose]();
  }
}
