// Creates .env from .env.example on first setup (never overwrites an existing .env).
import { existsSync, copyFileSync } from 'node:fs';
if (!existsSync('.env')) {
  copyFileSync('.env.example', '.env');
  console.log('[setup] .env created from .env.example — edit PUBLIC_WEB_URL / VITE_API_URL / LLM_API_KEY');
}
