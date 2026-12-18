process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'file:./test.db';
process.env.STEP_DELAY_MS = '0';
process.env.GUARDIAN_TIMEOUT_MS = '200';
if (process.env.TEST_LLM_INVALID_KEY !== '1') {
  process.env.LLM_ENABLED = 'false';
  process.env.LLM_API_KEY = '';
}
