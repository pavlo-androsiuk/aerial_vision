import { CAPTION_PRESETS, DEFAULT_PLANS } from '@vox/shared';
import type { PrismaService } from '../src/prisma/prisma.service';
import { PROFILE_SETTINGS, PROVIDERS, REVENUECAT_ENTITLEMENTS, VOICES } from './seed-data';

/** Plans, providers, voices and caption presets (idempotent; preserves admin edits). */
export async function seedCatalog(prisma: PrismaService): Promise<void> {
  for (const plan of Object.values(DEFAULT_PLANS)) {
    const { code, ...limits } = plan;
    await prisma.plan.upsert({
      where: { code },
      create: { code, ...limits, revenueCatEntitlement: REVENUECAT_ENTITLEMENTS[code] },
      update: {},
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
    await prisma.voice.create({ data: { ...v, providerModel: v.providerModel ?? null, sortOrder: order, defaultSettings: { ...PROFILE_SETTINGS[v.profile] } } });
  }
  for (const [i, p] of CAPTION_PRESETS.entries()) {
    await prisma.captionPreset.upsert({
      where: { id: p.id },
      create: { id: p.id, name: p.name, description: p.description, tier: p.tier, enabled: true, style: p.style, sortOrder: i, builtIn: true },
      update: { builtIn: true },
    });
  }
}
