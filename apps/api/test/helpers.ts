import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROVIDER_CAPABILITIES, renderProviderInput } from '@vox/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.module';
import { ProviderRegistry } from '../src/tts/provider-registry.service';
import { MailService } from '../src/mail/mail.service';
import { ProviderError, SynthesisRequest, SynthesisResult, TtsProviderAdapter } from '../src/tts/providers/provider.types';
import { seedCatalog } from '../prisma/seed-core';

/**
 * Test double for the ElevenLabs adapter: produces a real MP3 (sine tone, 60 ms per char) and
 * evenly spaced character timestamps, so the whole pipeline (chunking, alignment mapping,
 * concatenation, storage, rendering) runs for real without calling a paid API.
 */
export class FakeTtsProvider implements TtsProviderAdapter {
  readonly id = 'elevenlabs' as const;
  readonly displayName = 'Fake';
  readonly capabilities = { ...PROVIDER_CAPABILITIES.elevenlabs, chunkChars: 120 };
  calls: SynthesisRequest[] = [];
  failMode: 'none' | 'retryable' | 'permanent' = 'none';

  isConfigured() {
    return true;
  }

  async synthesize(req: SynthesisRequest): Promise<SynthesisResult> {
    this.calls.push(req);
    if (this.failMode === 'permanent') throw new ProviderError('elevenlabs', 422, 'rejected text', false, 'PROVIDER_REJECTED');
    if (this.failMode === 'retryable') throw new ProviderError('elevenlabs', 503, 'temporarily down', true);
    const input = renderProviderInput(req.script, req.chunk.start, req.chunk.end, { renderPause: (s) => `<break time="${s}s" />` });
    const chars = [...input.text];
    const per = 0.06;
    const dur = Math.max(0.3, chars.length * per);
    const dir = mkdtempSync(join(tmpdir(), 'fake-tts-'));
    const out = join(dir, 'a.mp3');
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=330:duration=${dur}`, '-ac', '1', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '64k', out]);
    if (r.status !== 0) throw new Error(r.stderr.toString());
    const audio = readFileSync(out);
    rmSync(dir, { recursive: true, force: true });
    return {
      audio,
      format: 'mp3',
      alignment: { kind: 'chars', input, data: { characters: chars, starts: chars.map((_, i) => i * per), ends: chars.map((_, i) => i * per + per * 0.9) } },
    };
  }
}

export interface TestContext {
  app: INestApplication;
  http: ReturnType<typeof request>;
  prisma: PrismaService;
  mail: MailService;
  fake: FakeTtsProvider;
  close: () => Promise<void>;
}

export async function createTestApp(): Promise<TestContext> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRole('all')] }).compile();
  const app = moduleRef.createNestApplication({ bodyParser: false, logger: false });
  configureApp(app);
  await app.init();
  const prisma = app.get(PrismaService);
  await resetDb(prisma);
  await app.get(RedisService).client.flushdb();
  await seedCatalog(prisma);
  const fake = new FakeTtsProvider();
  app.get(ProviderRegistry).register(fake);
  return {
    app,
    http: request(app.getHttpServer()),
    prisma,
    mail: app.get(MailService),
    fake,
    close: async () => {
      await app.close();
    },
  };
}

export async function resetDb(prisma: PrismaService): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`);
}

let counter = 0;
export async function registerUser(ctx: TestContext, opts: { verify?: boolean; plan?: 'FREE' | 'PRO' | 'BUSINESS'; role?: 'USER' | 'ADMIN' | 'SUPER_ADMIN'; language?: string } = {}) {
  const email = `user${Date.now()}${++counter}@example.com`;
  const password = 'Bezpieczne123';
  const res = await ctx.http.post('/v1/auth/register').send({ email, password, acceptTerms: true, acceptPrivacy: true, appLanguage: opts.language ?? 'pl' }).expect(201);
  const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email } });
  if (opts.verify !== false || opts.plan || opts.role) {
    await ctx.prisma.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: opts.verify === false ? null : new Date(), planCode: opts.plan ?? 'FREE', role: opts.role ?? 'USER' },
    });
  }
  return { id: user.id, email, password, token: res.body.accessToken as string, refreshToken: res.body.refreshToken as string };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function waitFor<T>(fn: () => Promise<T>, done: (v: T) => boolean, timeoutMs = 60_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (done(v)) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting: ${JSON.stringify(v).slice(0, 300)}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

export async function voiceId(ctx: TestContext, where: { language: string; tier?: string; gender?: string; locale?: string }) {
  const v = await ctx.prisma.voice.findFirstOrThrow({ where: { enabled: true, provider: 'elevenlabs', ...where } });
  return v.id;
}
