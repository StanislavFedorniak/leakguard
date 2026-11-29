import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Local development keeps TEST_DATABASE_URL in the root .env; CI sets it directly.
const rootEnvFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(rootEnvFile)) {
  process.loadEnvFile(rootEnvFile);
}

/** Tests against a real PostgreSQL. Kept apart, so that `npm test` needs no infrastructure. */
export default defineConfig({
  test: {
    include: ['test/**/*.int-spec.ts'],
    setupFiles: ['reflect-metadata'],
    // All files share one database and recreate its schema.
    fileParallelism: false,
    // Hooks apply migrations and start the whole application.
    hookTimeout: 30_000,
  },
});
