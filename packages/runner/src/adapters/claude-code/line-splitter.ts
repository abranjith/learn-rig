/** Longest stdout line the adapter accepts (a single stream-json event). */
export const MAX_LINE_CHARS = 16 * 1024 * 1024;

/**
 * Splits text chunks into lines (CRLF-safe). `push` returns the complete lines; `overflow` is
 * true once an unfinished line grows past the limit, after which nothing more is returned.
 */
export function createLineSplitter(maxLine = MAX_LINE_CHARS) {
  let pending = "";
  let overflow = false;
  const strip = (line: string) => (line.endsWith("\r") ? line.slice(0, -1) : line);
  return {
    push(chunk: string): string[] {
      if (overflow) {
        return [];
      }
      pending += chunk;
      const parts = pending.split("\n");
      pending = parts.pop() ?? "";
      const lines = parts.map(strip);
      const tooLong = lines.findIndex((line) => line.length > maxLine);
      if (tooLong >= 0 || pending.length > maxLine) {
        overflow = true;
        pending = "";
        return tooLong >= 0 ? lines.slice(0, tooLong) : lines;
      }
      return lines;
    },
    /** The last line when the stream ends without a newline. */
    flush(): string[] {
      const rest = pending;
      pending = "";
      return overflow || rest === "" ? [] : [strip(rest)];
    },
    get overflow() {
      return overflow;
    },
  };
}

/** A minimal async FIFO: producers push, one consumer awaits `next()`. */
export function createQueue<T>() {
  const items: T[] = [];
  let wake: (() => void) | undefined;
  return {
    push(item: T): void {
      items.push(item);
      wake?.();
      wake = undefined;
    },
    async next(): Promise<T> {
      while (items.length === 0) {
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
      return items.shift() as T;
    },
  };
}
