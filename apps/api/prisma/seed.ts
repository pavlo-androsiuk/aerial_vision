import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CAPTION_PRESETS, DEFAULT_PLANS } from '@vox/shared';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { MediaService } from '../src/media/media.service';
import { PasswordService } from '../src/auth/password.service';
import { loadEnv } from '../src/config/env';
import { LIBRARY_BACKGROUNDS, PROFILE_SETTINGS, PROVIDERS, REVENUECAT_ENTITLEMENTS, VOICES } from './seed-data';

/** Idempotent seed: safe to run on every deploy (existing admin edits are preserved). */
async function main() {
  const env = loadEnv();
  const app = await NestFactory.createApplicationContext(AppModule.forRole('api'), { logger: ['error', 'warn'] });
  const prisma = app.get(PrismaService);
  const media = app.get(MediaService);

  for (const plan of Object.values(DEFAULT_PLANS)) {
    const { code, ...limits } = plan;
    await prisma.plan.upsert({
      where: { code },
      create: { code, ...limits, revenueCatEntitlement: REVENUECAT_ENTITLEMENTS[code] },
      update: {}, // keep admin-edited limits
    });
  }

  for (const p of PROVIDERS) {
    await prisma.ttsProvider.upsert({
      where: { id: p.id },
      create: { id: p.id, name: p.name, enabled: p.enabled, priority: p.priority, pricing: p.pricing, defaultModels: p.defaultModels },
      update: { name: p.name },
    });
  }

  let order = 0;
  for (const v of VOICES) {
    order++;
    const existing = await prisma.voice.findFirst({ where: { provider: v.provider, providerVoiceId: v.providerVoiceId, locale: v.locale, tier: v.tier } });
    if (existing) continue;
    await prisma.voice.create({
      data: { ...v, providerModel: v.providerModel ?? null, sortOrder: order, defaultSettings: { ...PROFILE_SETTINGS[v.profile] } },
    });
  }

  for (const [i, p] of CAPTION_PRESETS.entries()) {
    await prisma.captionPreset.upsert({
      where: { id: p.id },
      create: { id: p.id, name: p.name, description: p.description, tier: p.tier, enabled: true, style: p.style, sortOrder: i, builtIn: true },
      update: { builtIn: true },
    });
  }

  // Library backgrounds generated with FFmpeg (no licensing issues).
  const tmp = resolve(env.RENDER_TMP_DIR, 'seed');
  mkdirSync(tmp, { recursive: true });
  for (const [i, b] of LIBRARY_BACKGROUNDS.entries()) {
    if (await prisma.backgroundItem.findFirst({ where: { name: b.name } })) continue;
    const out = join(tmp, `bg-${i}.${b.kind === 'image' ? 'png' : 'mp4'}`);
    const args =
      b.kind === 'image'
        ? ['-y', '-f', 'lavfi', '-i', `${b.lavfi}:d=1`, '-frames:v', '1', out]
        : ['-y', '-f', 'lavfi', '-i', `${b.lavfi}:d=${b.seconds}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '24', '-movflags', '+faststart', out];
    const r = spawnSync(env.FFMPEG_PATH, ['-hide_banner', '-loglevel', 'error', ...args]);
    if (r.status !== 0) {
      console.warn(`Skipping background ${b.name}: ${r.stderr.toString().slice(0, 200)}`);
      continue;
    }
    const asset = await media.ingest({ path: out, originalname: out.split('/').pop()!, size: statSync(out).size }, b.kind === 'image' ? 'IMAGE' : 'VIDEO', {
      userId: null,
      isLibrary: true,
      maxBytes: 300 * 1024 * 1024,
    });
    await prisma.backgroundItem.create({ data: { name: b.name, category: b.category, tier: b.tier, mediaId: asset.id, sortOrder: i } });
  }

  if (env.SEED_SUPER_ADMIN_EMAIL && env.SEED_SUPER_ADMIN_PASSWORD) {
    const email = env.SEED_SUPER_ADMIN_EMAIL.toLowerCase();
    const exists = await prisma.user.findUnique({ where: { email } });
    if (!exists) {
      const now = new Date();
      await prisma.user.create({
        data: {
          email,
          passwordHash: await app.get(PasswordService).hash(env.SEED_SUPER_ADMIN_PASSWORD),
          displayName: 'Super Admin',
          role: 'SUPER_ADMIN',
          planCode: 'BUSINESS',
          emailVerifiedAt: now,
          termsAcceptedAt: now,
          privacyAcceptedAt: now,
          identities: { create: { provider: 'EMAIL', providerUserId: email, email } },
        },
      });
      console.log(`Created SUPER_ADMIN ${email}`);
    }
  }

  const counts = {
    plans: await prisma.plan.count(),
    providers: await prisma.ttsProvider.count(),
    voices: await prisma.voice.count(),
    enabledVoices: await prisma.voice.count({ where: { enabled: true } }),
    captionPresets: await prisma.captionPreset.count(),
    backgrounds: await prisma.backgroundItem.count(),
  };
  console.log('Seed complete', counts);
  await app.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
