import 'reflect-metadata';
import { startTelemetry } from './telemetry/tracing';

// Telemetry must start before the app so auto-instrumentations can patch.
startTelemetry();

import { Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { patchNestJsSwagger } from 'nestjs-zod';
import { createApp } from './app';

async function bootstrap(): Promise<void> {
  patchNestJsSwagger();
  const app = await createApp();

  const docConfig = new DocumentBuilder()
    .setTitle('Freelancer Invoicing System API')
    .setVersion('1.0.0')
    .addApiKey({ type: 'apiKey', name: 'x-api-key', in: 'header' }, 'ApiKeyAuth')
    .build();
  const document = SwaggerModule.createDocument(app, docConfig);
  SwaggerModule.setup('docs', app, document);

  const port = process.env.PORT ? Number(process.env.PORT) : 3000;
  await app.listen(port);
  new Logger('Bootstrap').log(`API listening on http://localhost:${port} (docs at /docs)`);
}

void bootstrap();
