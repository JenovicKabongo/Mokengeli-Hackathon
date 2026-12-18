import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  envDir: '../../', // monorepo root .env (VITE_API_URL)
  server: { host: true, port: 5173 },
  preview: { host: true, port: 5173 },
});
