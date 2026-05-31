import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { patchNestJsSwagger } from 'nestjs-zod';
import { createApp } from './app';

/**
 * Regenerate the OpenAPI spec from the code (the Zod schemas), for the CI
 * `oasdiff` gate (§8). Writes JSON to repo root `openapi.generated.json`.
 */
async function main(): Promise<void> {
  patchNestJsSwagger();
  const app = await createApp();

  const config = new DocumentBuilder()
    .setTitle('Freelancer Invoicing System API')
    .setVersion('1.0.0')
    .addApiKey({ type: 'apiKey', name: 'x-api-key', in: 'header' }, 'ApiKeyAuth')
    .build();
  const document = SwaggerModule.createDocument(app, config);

  const out = resolve(__dirname, '../../../openapi.generated.json');
  writeFileSync(out, JSON.stringify(document, null, 2));
  await app.close();
  // eslint-disable-next-line no-console
  console.log(`Wrote ${out}`);
}

void main();
