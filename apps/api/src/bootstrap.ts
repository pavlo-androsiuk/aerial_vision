import { INestApplication } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import express from 'express';
import { loadEnv } from './config/env';

/** HTTP hardening shared by main.ts and the e2e tests. */
export function configureApp(app: INestApplication): void {
  const env = loadEnv();
  app.useLogger(app.get(Logger));
  const http = app.getHttpAdapter().getInstance() as express.Express;
  http.set('trust proxy', 1);
  http.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(express.json({ limit: '1mb' }));
  // HTML forms of the e-mail landing pages (/v1/links/*)
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));
  app.enableCors({
    origin: env.CORS_ORIGINS.length ? env.CORS_ORIGINS : false,
    credentials: false,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id'],
  });
  app.setGlobalPrefix('v1');
  app.enableShutdownHooks();
}
