import * as path from 'node:path';
import * as dotenv from 'dotenv';

// Load the monorepo root .env (apps/api/src -> ../../../.env), without overriding env set by tests.
dotenv.config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });
dotenv.config({ path: path.resolve(__dirname, '../../../../.env'), quiet: true }); // when running from dist/src

const num = (v: string | undefined, d: number) => (v === undefined || v === '' || isNaN(Number(v)) ? d : Number(v));

export function loadConfig() {
  const apiKey = process.env.LLM_API_KEY ?? '';
  let llmEnabled = (process.env.LLM_ENABLED ?? 'true') === 'true';
  if (llmEnabled && !apiKey) {
    console.warn('[CONFIG] LLM_API_KEY is empty: LLM disabled (deterministic fallback only).');
    llmEnabled = false;
  }
  return {
    llmApiKey: apiKey,
    llmModel: process.env.LLM_MODEL || 'claude-opus-5-5',
    llmTimeoutMs: num(process.env.LLM_TIMEOUT_MS, 8000),
    llmEnabledDefault: llmEnabled,
    llmAvailable: !!apiKey,
    stepDelayMs: num(process.env.STEP_DELAY_MS, 1500),
    guardianTimeoutMs: num(process.env.GUARDIAN_TIMEOUT_MS, 20000),
    publicWebUrl: (process.env.PUBLIC_WEB_URL || 'http://localhost:5173').replace(/\/$/, ''),
    port: num(process.env.PORT, 3000),
  };
}

export type AppConfig = ReturnType<typeof loadConfig>;
export const APP_CONFIG = 'APP_CONFIG';
