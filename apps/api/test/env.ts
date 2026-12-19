process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'file:./test.db';
process.env.STEP_DELAY_MS = '0';
process.env.GUARDIAN_TIMEOUT_MS = '200';
// No API key → no AI (deterministic mode). LLM suites set their own key.
process.env.LLM_API_KEY = '';
