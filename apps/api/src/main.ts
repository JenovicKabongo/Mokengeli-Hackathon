import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module';
import { loadConfig } from './config';

async function bootstrap() {
  const config = loadConfig();
  const app = await NestFactory.create(AppModule, { logger: ['log', 'warn', 'error'] });
  app.enableCors({ origin: true });
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  Logger.log(`MOKENGELI API on http://0.0.0.0:${config.port} — IA ${config.llmEnabled ? `active (${config.llmModel})` : 'non configurée : mode sans IA'} — pages téléphone ${config.publicWebUrl}`, 'BOOT');
}
void bootstrap();
