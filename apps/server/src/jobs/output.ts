const LIMIT = 2 * 1024 * 1024;

export class JobOutput {
  #chunks: Buffer[] = [];
  #size = 0;
  truncated = false;

  append(text: string): void {
    if (!text) return;
    const chunk = Buffer.from(text);
    this.#chunks.push(chunk);
    this.#size += chunk.length;
    while (this.#size > LIMIT) {
      this.truncated = true;
      const oldest = this.#chunks[0];
      if (!oldest) break;
      const excess = this.#size - LIMIT;
      if (excess >= oldest.length) {
        this.#chunks.shift();
        this.#size -= oldest.length;
      } else {
        let start = excess;
        // Start at a UTF-8 character boundary.
        while (start < oldest.length && ((oldest[start] ?? 0) & 0xc0) === 0x80) start++;
        this.#chunks[0] = Buffer.from(oldest.subarray(start));
        this.#size -= start;
      }
    }
  }

  text(): string {
    return Buffer.concat(this.#chunks, this.#size).toString("utf8");
  }
}
