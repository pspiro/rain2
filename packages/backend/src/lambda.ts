import 'reflect-metadata';
import { startTelemetry } from './telemetry/tracing';

startTelemetry();

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import serverlessExpress from '@codegenie/serverless-express';
import type { Handler } from 'aws-lambda';
import type { INestApplication } from '@nestjs/common';
import { createApp } from './app';
import { ReconciliationService } from './modules/payment/reconciliation.service';
import { PrismaService } from './prisma/prisma.service';

/**
 * One-shot schema bootstrap. The Aurora cluster lives in a private VPC reachable
 * only from inside the Lambda, so the init migration is applied here (invoke with
 * `{ "source": "rain.migrate" }`). Idempotent: "already exists" errors are skipped.
 */
async function runMigration(instance: INestApplication): Promise<{ applied: number; skipped: number }> {
  const prisma = instance.get(PrismaService);
  // Asset layout: dist/lambda.js next to ../prisma/migrations (pnpm deploy keeps
  // the prisma/ dir alongside dist/).
  const sqlPath = join(__dirname, '..', 'prisma', 'migrations', '0001_init', 'migration.sql');
  const sql = readFileSync(sqlPath, 'utf8');
  const statements = sql
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  let applied = 0;
  let skipped = 0;
  for (const statement of statements) {
    try {
      await prisma.$executeRawUnsafe(statement);
      applied += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/already exists/i.test(msg)) {
        skipped += 1;
      } else {
        throw err;
      }
    }
  }
  return { applied, skipped };
}

let app: INestApplication | undefined;
let httpHandler: Handler | undefined;

async function getApp(): Promise<INestApplication> {
  if (!app) {
    app = await createApp();
    await app.init();
  }
  return app;
}

/**
 * One Lambda, two entry shapes:
 *  - EventBridge reconciliation trigger (event.source === 'rain.reconciliation')
 *    runs the nightly sweep.
 *  - Everything else is an API Gateway HTTP proxy event → serverless-express.
 */
export const handler: Handler = async (event, context, callback) => {
  if (event && (event as { source?: string }).source === 'rain.reconciliation') {
    const instance = await getApp();
    return instance.get(ReconciliationService).run();
  }

  if (event && (event as { source?: string }).source === 'rain.migrate') {
    const instance = await getApp();
    return runMigration(instance);
  }

  if (!httpHandler) {
    const instance = await getApp();
    const expressInstance = instance.getHttpAdapter().getInstance();
    httpHandler = serverlessExpress({ app: expressInstance });
  }
  return httpHandler(event, context, callback);
};
