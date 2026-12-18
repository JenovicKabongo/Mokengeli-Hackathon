import Anthropic from '@anthropic-ai/sdk';
import type { AppConfig } from '../config';
import type { LlmBlock, LlmClient, LlmMessage, LlmRequest, LlmResponse } from './llm.types';

export class AnthropicLlmClient implements LlmClient {
  readonly name = 'anthropic';
  private readonly client: Anthropic;

  constructor(private readonly config: AppConfig) {
    // maxRetries 0: each call is bounded by LLM_TIMEOUT_MS, the deterministic fallback takes over on failure.
    this.client = new Anthropic({ apiKey: config.llmApiKey || 'missing', timeout: config.llmTimeoutMs, maxRetries: 0 });
  }

  async complete(req: LlmRequest): Promise<LlmResponse> {
    const response = await this.client.messages.create({
      model: this.config.llmModel,
      max_tokens: req.maxTokens ?? 4000,
      system: req.system,
      // Low effort: the agent must answer within a few seconds during a live demo.
      output_config: { effort: 'low' },
      tools: req.tools?.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema as Anthropic.Tool.InputSchema })),
      messages: req.messages.map(toParam),
    });
    const content: LlmBlock[] = [];
    for (const b of response.content) {
      if (b.type === 'text') content.push({ type: 'text', text: b.text });
      else if (b.type === 'tool_use') content.push({ type: 'tool_use', id: b.id, name: b.name, input: b.input });
    }
    const sr = response.stop_reason;
    const stopReason = sr === 'end_turn' || sr === 'tool_use' || sr === 'max_tokens' || sr === 'refusal' ? sr : 'other';
    return { stopReason, content, raw: response.content };
  }
}

function toParam(m: LlmMessage): Anthropic.MessageParam {
  if (m.role === 'assistant' && m.raw) {
    return { role: 'assistant', content: m.raw as Anthropic.ContentBlockParam[] };
  }
  const content: Anthropic.ContentBlockParam[] = m.content.map((b) => {
    if (b.type === 'text') return { type: 'text', text: b.text };
    if (b.type === 'tool_use') return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
    return { type: 'tool_result', tool_use_id: b.toolUseId, content: b.content, is_error: b.isError ?? false };
  });
  return { role: m.role, content };
}
