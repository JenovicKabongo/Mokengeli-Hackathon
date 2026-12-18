import { Injectable } from '@nestjs/common';

/**
 * Strictly monotonic clock: every timestamp written by the app is unique and ordered.
 * This makes time-window metrics (and backtest replays) deterministic even when
 * STEP_DELAY_MS=0 creates several records within the same millisecond.
 */
@Injectable()
export class ClockService {
  private last = 0;
  nowMs(): number {
    const t = Math.max(Date.now(), this.last + 1);
    this.last = t;
    return t;
  }
  now(): Date {
    return new Date(this.nowMs());
  }
}
