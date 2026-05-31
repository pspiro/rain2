import 'reflect-metadata';
import { startTelemetry } from './telemetry/tracing';

startTelemetry();

import serverlessExpress from '@codegenie/serverless-express';
import type { Handler } from 'aws-lambda';
import type { INestApplication } from '@nestjs/common';
import { createApp } from './app';
import { ReconciliationService } from './modules/payment/reconciliation.service';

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

  if (!httpHandler) {
    const instance = await getApp();
    const expressInstance = instance.getHttpAdapter().getInstance();
    httpHandler = serverlessExpress({ app: expressInstance });
  }
  return httpHandler(event, context, callback);
};
