import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

// The repository keeps a single .env in the root, shared with the server.
const envDir = fileURLToPath(new URL('..', import.meta.url));

// Terminals on Windows may start in `c:\...` instead of `C:\...`. Vite then treats the two spellings
// as different modules and bundles React twice, which breaks hooks and leaves the page blank.
const root = realpathSync.native(fileURLToPath(new URL('.', import.meta.url)));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, envDir, 'VITE_');

  return {
    root,
    envDir,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      port: 5173,
      // In development the client and the API share one origin through this proxy,
      // so the session cookie works without CORS.
      proxy: {
        '/api': env.VITE_API_PROXY_TARGET ?? 'http://localhost:3000',
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/**/*.test.{ts,tsx}', 'src/main.tsx', 'src/test/**'],
      },
    },
  };
});
