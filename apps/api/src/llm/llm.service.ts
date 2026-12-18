import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';
import { DemoStateService } from '../demo/demo-state.service';
import { LLM_CLIENT, LlmClient, LlmRequest, LlmResponse } from './llm.types';

@Injectable()
export class LlmService {
  private readonly logger = new Logger('LLM');
  constructor(
    @Inject(LLM_CLIENT) private readonly client: LlmClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly demo: DemoStateService,
  ) {}

  get enabled(): boolean {
    return this.demo.llmEnabled;
  }

  /** One LLM call, hard-bounded by LLM_TIMEOUT_MS (in addition to the SDK timeout). */
  async complete(req: LlmRequest): Promise<LlmResponse> {
    if (!this.enabled) throw new Error('LLM disabled');
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, rej) => {
      timer = setTimeout(() => rej(new Error(`LLM timeout after ${this.config.llmTimeoutMs} ms`)), this.config.llmTimeoutMs);
      timer.unref?.();
    });
    try {
      return await Promise.race([this.client.complete(req), timeout]);
    } catch (e) {
      this.logger.warn(`LLM call failed: ${(e as Error).message}`);
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
