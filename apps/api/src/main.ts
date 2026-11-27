import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule, ProcessRole } from './app.module';
import { configureApp } from './bootstrap';
import { loadEnv } from './config/env';

async function bootstrap() {
  const env = loadEnv();
  const role: ProcessRole = env.PROCESS_ROLE === 'worker' ? 'api' : env.PROCESS_ROLE;
  const app = await NestFactory.create(AppModule.forRole(role), { bufferLogs: true, bodyParser: false });
  configureApp(app);
  await app.listen(env.PORT, '0.0.0.0');
}

void bootstrap();
