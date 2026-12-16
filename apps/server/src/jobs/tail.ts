import { open } from "node:fs/promises";
import { join } from "node:path";
import { type JobLogEvent, parseJobLog } from "@learn-rig/contract";

const CHUNK_BYTES = 64 * 1024;
const MAX_LINE_BYTES = 8 * 1024 * 1024;

/** Only complete JSONL lines are emitted. Holds partial UTF-8 bytes until a newline arrives. */
export class JobTail {
  readonly #file: string;
  readonly #id: string;
  #offset = 0;
  #partial = Buffer.alloc(0);
  #discardLine = false;
  #pending: Promise<void> = Promise.resolve();

  constructor(jobsDir: string, id: string) {
    this.#file = join(jobsDir, `${id}.jsonl`);
    this.#id = id;
  }

  poll(emit: (event: JobLogEvent) => void): Promise<void> {
    const current = this.#pending.then(() => this.#read(emit));
    this.#pending = current.catch(() => undefined);
    return current;
  }

  async #read(emit: (event: JobLogEvent) => void): Promise<void> {
    const file = await open(this.#file, "r").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (!file) return;
    try {
      const size = (await file.stat()).size;
      if (size < this.#offset) {
        this.#offset = 0;
        this.#partial = Buffer.alloc(0);
        this.#discardLine = false;
      }
      const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
      while (this.#offset < size) {
        const { bytesRead } = await file.read(
          chunk,
          0,
          Math.min(chunk.length, size - this.#offset),
          this.#offset,
        );
        if (!bytesRead) return;
        this.#offset += bytesRead;
        this.#lines(chunk.subarray(0, bytesRead), emit);
      }
    } finally {
      await file.close();
    }
  }

  #lines(chunk: Buffer, emit: (event: JobLogEvent) => void): void {
    let start = 0;
    for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, start)) {
      const piece = chunk.subarray(start, end);
      if (!this.#discardLine && this.#partial.length + piece.length <= MAX_LINE_BYTES) {
        const line = Buffer.concat([this.#partial, piece]).toString("utf8");
        for (const event of parseJobLog(line).events) if (event.jobId === this.#id) emit(event);
      }
      this.#partial = Buffer.alloc(0);
      this.#discardLine = false;
      start = end + 1;
    }
    const rest = chunk.subarray(start);
    if (this.#discardLine || this.#partial.length + rest.length > MAX_LINE_BYTES) {
      this.#partial = Buffer.alloc(0);
      this.#discardLine = true;
    } else if (rest.length) this.#partial = Buffer.concat([this.#partial, rest]);
  }
}
