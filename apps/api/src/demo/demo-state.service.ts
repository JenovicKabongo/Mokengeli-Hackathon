import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';

/** In-memory demo switches. */
@Injectable()
export class DemoStateService {
  shield = false;
  llmEnabled: boolean;
  /** Incremented on every reset: background work from a previous epoch stops. */
  epoch = 0;
  running: { runId: string; variant: 'BASE' | 'EVASION'; epoch: number } | null = null;

  constructor(@Inject(APP_CONFIG) readonly config: AppConfig) {
    this.llmEnabled = config.llmEnabledDefault;
  }

  resetDefaults() {
    this.shield = false;
    this.llmEnabled = this.config.llmEnabledDefault;
    this.epoch++;
    this.running = null;
  }

  setLlm(enabled: boolean) {
    // Cannot enable the LLM without an API key.
    this.llmEnabled = enabled && this.config.llmAvailable;
  }
}
