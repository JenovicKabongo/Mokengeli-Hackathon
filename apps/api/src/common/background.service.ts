import { Injectable, Logger } from '@nestjs/common';

/** Tracks fire-and-forget work (Blue analysis, Red runs) so tests can await idleness. */
@Injectable()
export class BackgroundService {
  private readonly logger = new Logger('BG');
  private readonly pending = new Set<Promise<unknown>>();

  run(label: string, fn: () => Promise<unknown>): void {
    const p: Promise<unknown> = (async () => {
      try {
        await fn();
      } catch (e) {
        this.logger.error(`${label} failed: ${(e as Error).message}`);
      }
    })();
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p));
  }

  async idle(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.all([...this.pending]);
    }
  }
}
