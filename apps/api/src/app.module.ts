import { DynamicModule, Module, Provider } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { BullModule } from '@nestjs/bullmq';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { ConfigModule, ENV } from './config/config.module';
import { Env, loadEnv } from './config/env';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule, RedisService } from './redis/redis.module';
import { ErrorsModule } from './errors/error-reporter.service';
import { AuditModule } from './audit/audit.service';
import { StorageModule } from './storage/storage.module';
import { MailModule } from './mail/mail.service';
import { PlansModule } from './plans/plans.service';
import { FfmpegModule } from './ffmpeg/ffmpeg.service';
import { NotificationsModule } from './notifications/push.service';
import { AuthModule } from './auth/auth.module';
import { AuthGuard, RolesGuard } from './auth/guards';
import { BillingModule } from './billing/billing.module';
import { TtsModule } from './tts/tts.module';
import { TtsProcessor } from './tts/tts.processor';
import { QUEUES } from './queue/queues';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { RedisThrottlerStorage, UserThrottlerGuard } from './common/throttler';
import { VoicesController } from './voices/voices.controller';
import { VoicesService } from './voices/voices.service';
import { ProjectsController } from './projects/projects.controller';
import { ProjectsService } from './projects/projects.service';
import { MediaController } from './media/media.controller';
import { MediaService } from './media/media.service';
import { LibraryController } from './library/library.controller';
import { LibraryService } from './library/library.service';
import { RenderController } from './render/render.controller';
import { RenderService } from './render/render.service';
import { RenderProcessor } from './render/render.processor';
import { FontRegistry } from './render/font-registry';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';
import { AdminController } from './admin/admin.controller';
import { AdminService } from './admin/admin.service';
import { AdminContentService } from './admin/admin-content.service';
import { EvaluationsService } from './evaluations/evaluations.service';
import { EvaluationProcessor } from './evaluations/evaluation.processor';
import { HealthController } from './health/health.controller';
import { RetentionService } from './retention/retention.service';

export type ProcessRole = 'api' | 'worker' | 'all';

@Module({})
export class AppModule {
  static forRole(role: ProcessRole): DynamicModule {
    const env = loadEnv();
    const workerProviders: Provider[] = role === 'api' ? [] : [TtsProcessor, RenderProcessor, EvaluationProcessor, RetentionService];
    return {
      module: AppModule,
      imports: [
        ConfigModule,
        LoggerModule.forRoot({
          pinoHttp: {
            level: env.LOG_LEVEL,
            genReqId: (req) => (req.headers['x-request-id'] as string) || randomUUID(),
            redact: ['req.headers.authorization', 'req.headers.cookie', 'req.body.password', 'req.body.refreshToken', 'req.body.idToken'],
            autoLogging: { ignore: (req) => req.url?.startsWith('/v1/health') ?? false },
            transport: env.NODE_ENV === 'development' ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
          },
        }),
        PrismaModule,
        RedisModule,
        ErrorsModule,
        AuditModule,
        StorageModule,
        MailModule,
        PlansModule,
        FfmpegModule,
        NotificationsModule,
        AuthModule,
        BillingModule,
        BullModule.forRootAsync({
          inject: [ENV],
          useFactory: (e: Env) => {
            const u = new URL(e.REDIS_URL);
            return {
              connection: {
                host: u.hostname,
                port: Number(u.port || 6379),
                username: u.username || undefined,
                password: u.password || undefined,
                db: u.pathname && u.pathname !== '/' ? Number(u.pathname.slice(1)) : 0,
                tls: u.protocol === 'rediss:' ? {} : undefined,
              },
              prefix: 'vox',
            };
          },
        }),
        BullModule.registerQueue({ name: QUEUES.render }, { name: QUEUES.evaluation }),
        TtsModule,
        ThrottlerModule.forRootAsync({
          inject: [RedisService],
          useFactory: (redis: RedisService) => ({
            throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
            storage: new RedisThrottlerStorage(redis.client),
            skipIf: () => process.env.DISABLE_RATE_LIMIT === '1',
          }),
        }),
        ...(role === 'api' ? [] : [ScheduleModule.forRoot()]),
      ],
      controllers: [
        HealthController,
        UsersController,
        VoicesController,
        ProjectsController,
        MediaController,
        LibraryController,
        RenderController,
        AdminController,
      ],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: UserThrottlerGuard },
        { provide: APP_FILTER, useClass: HttpExceptionFilter },
        VoicesService,
        ProjectsService,
        MediaService,
        LibraryService,
        RenderService,
        FontRegistry,
        UsersService,
        AdminService,
        AdminContentService,
        EvaluationsService,
        ...workerProviders,
      ],
    };
  }
}
