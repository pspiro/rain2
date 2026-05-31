import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Start a throwaway PostgreSQL 16 container and push the Prisma schema into it.
 * Requires Docker. The connection string is written to a file the per-worker
 * setup reads (env set here does NOT propagate to Jest workers).
 */
export default async function globalSetup(): Promise<void> {
  const container = await new PostgreSqlContainer('postgres:16-alpine').start();
  const url = container.getConnectionUri();
  (globalThis as unknown as { __PG_CONTAINER__: unknown }).__PG_CONTAINER__ = container;

  writeFileSync(resolve(__dirname, '.db-url'), url);

  execSync('npx prisma db push --force-reset --skip-generate', {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'inherit',
    cwd: resolve(__dirname, '../../'),
  });
}
