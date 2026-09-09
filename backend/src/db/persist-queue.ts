/**
 * Serializes fire-and-forget persistence writes so logs/activity stay
 * ordered without forcing every analyzer/planner call site to await.
 */
import { redactUnknown } from '../config/redact';

export class PersistQueue {
  private tail: Promise<void> = Promise.resolve();

  enqueue(work: () => Promise<void>): void {
    this.tail = this.tail
      .then(work)
      .catch((error: unknown) => {
        console.error('Persistence write failed:', redactUnknown(error));
      });
  }

  async flush(): Promise<void> {
    await this.tail;
  }
}
