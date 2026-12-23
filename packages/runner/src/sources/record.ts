import {
  canonicalJson,
  type Diagnostic,
  error,
  NODES_DIR,
  type SourceRecord,
  type SourceVia,
} from "@learn-rig/contract";
import type { JobLogDraft } from "../job/log.js";
import { hashSourceText, SOURCE_NORMALIZATION_VERSION } from "./normalize.js";
import { normalizeSourcePath, normalizeSourceUrl } from "./observe.js";
import type { ObservedRead, ProposedSourceRecord, ReadResult } from "./types.js";

/**
 * Completes the source records an agent proposed (plan §7 "Sources are recorded by the
 * runner"). A record is kept only when the agent really read that source in this task; the
 * runner then reads it again itself and hashes what it got, so a hash never comes from the
 * agent. A record that already exists at HEAD, with the same id and `via`, is carried over.
 */

export interface SourceReaders {
  local(sourceId: string, path: string): Promise<ReadResult>;
  web(url: string): Promise<ReadResult>;
  mcp(sourceId: string, tool: string, args: Record<string, unknown>): Promise<ReadResult>;
}

export interface RecordSourcesInput {
  readonly taskId: string;
  /** node id → the records the agent proposed for it. */
  readonly proposed: Readonly<Record<string, readonly ProposedSourceRecord[]>>;
  readonly observed: readonly ObservedRead[];
  readonly stale?: Readonly<Record<string, readonly string[]>>;
  /** node id → its records in `sources.yaml` at HEAD. */
  readonly head: ReadonlyMap<string, readonly SourceRecord[]>;
  readonly provided?: ReadonlyMap<string, ReadResult> | undefined;
  readonly readers: SourceReaders;
  readonly clock: () => Date;
}

export interface RecordSourcesResult {
  /** node id → its completed records (new and carried over), in proposal order. */
  readonly records: Readonly<Record<string, readonly SourceRecord[]>>;
  /** node id → the ids recorded or carried over in this task, for the citation gate. */
  readonly recordedSourceIds: ReadonlyMap<string, ReadonlySet<string>>;
  readonly diagnostics: readonly Diagnostic[];
  readonly events: readonly JobLogDraft[];
}

/** `via` in the form the recorder compares and stores: path and url normalized. */
export function normalizeVia(via: SourceVia): SourceVia {
  if (via.type === "local") {
    return { ...via, path: normalizeSourcePath(via.path) };
  }
  if (via.type === "web") {
    return { ...via, url: normalizeSourceUrl(via.url) ?? via.url };
  }
  return via;
}

function sameVia(a: SourceVia, b: SourceVia): boolean {
  return canonicalJson(normalizeVia(a)) === canonicalJson(normalizeVia(b));
}

/** True when the agent's read is the one the record names. */
export function readMatches(via: SourceVia, read: ObservedRead): boolean {
  const normal = normalizeVia(via);
  switch (normal.type) {
    case "local":
      return read.kind === "local" && read.sourceId === normal.source && read.path === normal.path;
    case "web":
      return read.kind === "web" && read.url === normal.url;
    case "mcp":
      return (
        read.kind === "mcp" &&
        read.sourceId === normal.source &&
        read.tool === normal.tool &&
        canonicalJson(read.args ?? {}) === canonicalJson(normal.args)
      );
  }
}

export function readVia(via: SourceVia, readers: SourceReaders): Promise<ReadResult> {
  switch (via.type) {
    case "local":
      return readers.local(via.source, via.path);
    case "web":
      return readers.web(via.url);
    case "mcp":
      return readers.mcp(via.source, via.tool, via.args);
  }
}

function describeVia(via: SourceVia): string {
  switch (via.type) {
    case "local":
      return `${via.path} in local source ${via.source}`;
    case "web":
      return via.url;
    case "mcp":
      return `${via.tool} on MCP source ${via.source}`;
  }
}

export async function recordSources(input: RecordSourcesInput): Promise<RecordSourcesResult> {
  const records: Record<string, SourceRecord[]> = {};
  const recordedSourceIds = new Map<string, Set<string>>();
  const diagnostics: Diagnostic[] = [];
  const events: JobLogDraft[] = [];
  // One read per source per task, however many records name it.
  const reads = new Map<string, Promise<{ result: ReadResult; at: Date }>>();

  for (const [node, proposals] of Object.entries(input.proposed)) {
    const file = `${NODES_DIR}/${node}/sources.yaml`;
    const out: SourceRecord[] = [];
    const ids = new Set<string>();
    const head = input.head.get(node) ?? [];
    const stale = new Set(input.stale?.[node]);
    for (const [index, proposal] of proposals.entries()) {
      const field = `records[${index}]`;
      const existing = head.find(({ id }) => id === proposal.id);
      const replace = stale.has(proposal.id);
      if (!replace && existing !== undefined && sameVia(existing.via, proposal.via)) {
        out.push(existing);
        ids.add(existing.id);
        continue;
      }
      const via = normalizeVia(proposal.via);
      const unrecorded = (code: string, reason: string) => {
        diagnostics.push(error(code, file, field, `source ${proposal.id}: ${reason}`));
        events.push({
          type: "source_unrecorded",
          taskId: input.taskId,
          node,
          recordId: proposal.id,
          reason,
        });
      };
      if (replace && existing !== undefined && !sameVia(existing.via, via)) {
        unrecorded("source.stale.via", "keep the same source when updating this record");
        continue;
      }
      if (!input.observed.some((read) => readMatches(via, read))) {
        unrecorded(
          "source.unrecorded",
          `the agent did not read ${describeVia(via)} in this task, so it cannot be recorded`,
        );
        continue;
      }
      const key = canonicalJson(via.type === "web" ? { type: "web", url: via.url } : via);
      let pending = reads.get(key);
      if (pending === undefined) {
        const at = input.clock();
        const cached = via.type === "web" ? input.provided?.get(via.url) : undefined;
        pending = (cached ? Promise.resolve(cached) : readVia(via, input.readers)).then(
          (result) => ({ result, at }),
        );
        reads.set(key, pending);
      }
      const { result, at } = await pending;
      if ("problem" in result) {
        unrecorded(
          "source.unreadable",
          `the runner could not read ${describeVia(via)} again (${result.problem.code}): ${result.problem.message}`,
        );
        continue;
      }
      const hash = await hashSourceText(result.text);
      const section = proposal.section ?? (replace ? existing?.section : undefined);
      const record: SourceRecord = {
        id: proposal.id,
        via: replace ? (existing?.via ?? via) : via,
        ...(section === undefined ? {} : { section }),
        fetchedAt: at.toISOString(),
        hash,
      };
      out.push(record);
      ids.add(record.id);
      events.push({
        type: "source_recorded",
        taskId: input.taskId,
        node,
        recordId: record.id,
        via,
        hash,
        normalization: SOURCE_NORMALIZATION_VERSION,
      });
    }
    records[node] = out;
    recordedSourceIds.set(node, ids);
  }
  return { records, recordedSourceIds, diagnostics, events };
}
