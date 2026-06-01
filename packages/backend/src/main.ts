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
    // Tag order here defines section order in Swagger UI.
    .addTag('Clients', "A freelancer's clients; mints the client portal key.")
    .addTag('Projects', 'Projects and the credit-card-style statement (balance + ledger).')
    .addTag('Invoices', 'Create, list, send (created → sent), and edit invoices.')
    .addTag('Payments', 'Record manual payments and read payments (freelancer-scoped).')
    .addTag(
      'For use by clients',
      "Endpoints the client calls: the public pay page (get-pay-summary, checkout) and the client portal scoped to that client's own projects.",
    )
    .addTag('Webhooks', 'Signature-verified provider callbacks (Stripe, Coinbase).')
    .addTag('Misc', 'Freelancer sign-up (create-freelancer, public) and the liveness probe.')
    .build();
  const document = SwaggerModule.createDocument(app, docConfig);
  SwaggerModule.setup('docs', app, document);

  const port = process.env.PORT ? Number(process.env.PORT) : 3000;
  await app.listen(port);
  new Logger('Bootstrap').log(`API listening on http://localhost:${port} (docs at /docs)`);
}

void bootstrap();
