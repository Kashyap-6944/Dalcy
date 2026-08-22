/**
 * Port allocator service.
 *
 * Responsibility: pick an unused host port in [3100, 3999], reserve it in
 * process memory, and support later release. Does not start containers.
 */
import net from 'node:net';

const PORT_RANGE_START = 3100;
const PORT_RANGE_END = 3999;

/**
 * Allocates host ports for published containers.
 * Reserved ports are tracked in-memory until `release()` (future cleanup).
 */
export class PortAllocatorService {
  /** Ports currently reserved by Publy in this process. */
  private readonly reserved = new Set<number>();

  /**
   * Finds the next free port in 3100–3999, reserves it, and returns it.
   */
  async allocate(): Promise<number> {
    for (let port = PORT_RANGE_START; port <= PORT_RANGE_END; port += 1) {
      if (this.reserved.has(port)) {
        continue;
      }

      const free = await isHostPortAvailable(port);

      if (!free) {
        continue;
      }

      this.reserved.add(port);
      return port;
    }

    throw new PortAllocatorError(
      `No available host ports in range ${PORT_RANGE_START}-${PORT_RANGE_END}.`,
    );
  }

  /**
   * Releases a previously allocated port so it can be reused.
   * Intended for stop/cleanup milestones.
   */
  release(port: number): void {
    this.reserved.delete(port);
  }

  /**
   * Marks a port as in use without probing, e.g. when adopting a container
   * that survived a backend restart.
   */
  reserve(port: number): void {
    this.reserved.add(port);
  }

  /** Whether this process currently holds `port`. */
  isReserved(port: number): boolean {
    return this.reserved.has(port);
  }
}

export class PortAllocatorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PortAllocatorError';
  }
}

/** Shared singleton used by the container runner. */
export const portAllocator = new PortAllocatorService();

/**
 * Probes whether the OS will let us bind `port` on 0.0.0.0.
 */
function isHostPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();

    server.once('error', () => {
      resolve(false);
    });

    server.once('listening', () => {
      server.close(() => resolve(true));
    });

    server.listen(port, '0.0.0.0');
  });
}
