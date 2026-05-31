import { type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import type { AppConfiguration } from './config/configuration';

/**
 * Build the Nest application (shared by the local server, the Lambda handler, and
 * the component tests). `rawBody: true` makes req.rawBody available for webhook
 * signature verification.
 */
export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });

  const config = app.get(ConfigService) as ConfigService<AppConfiguration, true>;
  const corsOrigin = config.get('corsOrigin', { infer: true });

  // CORS allowlist (§6): SPA origin only, no credentials, header x-api-key.
  app.enableCors({
    origin: corsOrigin,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['x-api-key', 'Content-Type'],
    credentials: false,
  });

  // Bodies/queries are validated by the global ZodValidationPipe (AppModule)
  // against the shared schemas; ParseUUIDPipe guards path params per-route.
  return app;
}
