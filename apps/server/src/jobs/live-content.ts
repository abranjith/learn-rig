import type { JobLogEvent } from "@learn-rig/contract";

/**
 * Reloads a course while a job writes it, and says when that is done. One per job: after a task
 * that didn't succeed, a refresh may have read files that were put back since.
 */
export class LiveContent {
  readonly #refresh: () => Promise<void>;
  readonly #changed: () => void;
  #refreshed = false;
  #waiting: Promise<void> | undefined;

  constructor(refresh: () => Promise<void>, changed: () => void) {
    this.#refresh = refresh;
    this.#changed = changed;
  }

  see(event: JobLogEvent): void {
    const restored = event.type === "task_end" && event.status !== "succeeded";
    if (event.type !== "commit" && !(restored && this.#refreshed)) return;
    this.#refreshed = true;
    const done = this.#refresh();
    // Several commits share one refresh, and one message.
    if (done === this.#waiting) return;
    this.#waiting = done;
    void done.then(
      () => this.#changed(),
      () => undefined,
    );
  }
}
