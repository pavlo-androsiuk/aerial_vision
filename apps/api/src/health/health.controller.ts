import { Controller, Get, Inject } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { spawnSync } from 'node:child_process';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.module';
import { ProviderRegistry } from '../tts/provider-registry.service';
import { Public } from '../common/decorators';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly registry: ProviderRegistry,
  ) {}

  @Public()
  @SkipThrottle()
  @Get()
  async health() {
    const check = async (fn: () => Promise<unknown>) => {
      try {
        await fn();
        return 'ok';
      } catch (e) {
        return `error: ${(e as Error).message}`;
      }
    };
    const db = await check(() => this.prisma.$queryRaw`SELECT 1`);
    const redis = await check(() => this.redis.client.ping());
    const ffmpeg = spawnSync(this.env.FFMPEG_PATH, ['-version']).status === 0 ? 'ok' : 'missing';
    const providers = Object.fromEntries(this.registry.all().map((a) => [a.id, a.isConfigured() ? 'configured' : 'not-configured']));
    const ok = db === 'ok' && redis === 'ok';
    return { status: ok ? 'ok' : 'degraded', db, redis, ffmpeg, providers, version: process.env.npm_package_version ?? '0.1.0' };
  }
}
