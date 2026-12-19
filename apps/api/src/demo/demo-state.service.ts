import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';

/** In-memory demo switches. */
@Injectable()
export class DemoStateService {
  shield = false;
  /** Incremented on every reset: background work from a previous epoch stops. */
  epoch = 0;
  running: { runId: string; variant: 'BASE' | 'EVASION'; epoch: number } | null = null;

  constructor(@Inject(APP_CONFIG) readonly config: AppConfig) {}

  /** AI on iff an API key is configured (fixed at boot). */
  get llmEnabled(): boolean {
    return this.config.llmEnabled;
  }

  resetDefaults() {
    this.shield = false;
    this.epoch++;
    this.running = null;
  }
}
