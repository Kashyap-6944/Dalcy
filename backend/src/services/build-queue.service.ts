/**
 * Single-host in-memory build slot limiter.
 *
 * Beta only: this queue lives in the API process. It is not shared across
 * multiple API replicas. Documented in docs/beta-launch.md.
 */
import { env } from '../config/env';

export class BuildQueueService {
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly maxConcurrent = env.maxConcurrentBuilds) {}

  get running(): number {
    return this.active;
  }

  get waiting(): number {
    return this.waiters.length;
  }

  get max(): number {
    return Math.max(1, this.maxConcurrent);
  }

  isSaturated(): boolean {
    return this.active >= this.max;
  }

  async acquire(): Promise<{ queued: boolean }> {
    const queued = this.isSaturated();
    while (this.active >= this.max) {
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    }
    this.active += 1;
    return { queued };
  }

  release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.waiters.shift();
    if (next) {
      next();
    }
  }
}

export const buildQueue = new BuildQueueService();
