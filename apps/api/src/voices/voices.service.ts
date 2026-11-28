import { Injectable, Logger } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import {
  canUseVoiceTier,
  LanguageCode,
  PROVIDER_CAPABILITIES,
  ProviderId,
  VOICE_PROFILE_LABELS,
  VoiceProfile,
  VoiceTier,
  voiceSettingsSchema,
} from '@vox/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { StorageKeys, StorageService } from '../storage/storage.service';
import { ProviderRegistry } from '../tts/provider-registry.service';
import { TtsPipelineService } from '../tts/tts-pipeline.service';
import { ProviderBudgetService } from '../tts/provider-budget.service';
import { Errors } from '../common/errors';
import type { TtsProvider, Voice } from '../generated/prisma/client';
import { SAMPLE_TEXTS } from './sample-texts';

export interface VoiceDto {
  id: string;
  name: string;
  language: string;
  locale: string;
  gender: string;
  profile: string;
  profileLabel: { pl: string; uk: string; en: string };
  tier: string;
  description: string;
  provider: string;
  providerName: string;
  capabilities: (typeof PROVIDER_CAPABILITIES)[ProviderId];
  defaultSettings: Record<string, number>;
  locked: boolean;
  available: boolean;
  hasSample: boolean;
  qualityScore: number | null;
}

@Injectable()
export class VoicesService {
  private readonly logger = new Logger(VoicesService.name);
  private readonly sampleLocks = new Map<string, Promise<string>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly registry: ProviderRegistry,
    private readonly pipeline: TtsPipelineService,
    private readonly storage: StorageService,
    private readonly budget: ProviderBudgetService,
  ) {}

  toDto(v: Voice & { ttsProvider: TtsProvider }, allowedTiers: VoiceTier[]): VoiceDto {
    const adapter = this.registry.adapter(v.provider);
    return {
      id: v.id,
      name: v.name,
      language: v.language,
      locale: v.locale,
      gender: v.gender,
      profile: v.profile,
      profileLabel: VOICE_PROFILE_LABELS[v.profile as VoiceProfile] ?? { pl: v.profile, uk: v.profile, en: v.profile },
      tier: v.tier,
      description: v.description,
      provider: v.provider,
      providerName: v.ttsProvider.name,
      capabilities: adapter.capabilities,
      defaultSettings: voiceSettingsSchema.parse(v.defaultSettings ?? {}),
      locked: !canUseVoiceTier({ voiceTiers: allowedTiers }, v.tier as VoiceTier),
      available: v.ttsProvider.enabled && adapter.isConfigured(),
      hasSample: !!v.sampleKey,
      qualityScore: v.qualityScore,
    };
  }

  async list(userId: string, filter: { language?: string; gender?: string }): Promise<VoiceDto[]> {
    const ent = await this.plans.entitlements(userId);
    const voices = await this.prisma.voice.findMany({
      where: {
        enabled: true,
        ttsProvider: { enabled: true },
        ...(filter.language ? { language: filter.language } : {}),
        ...(filter.gender ? { gender: filter.gender } : {}),
      },
      include: { ttsProvider: true },
      orderBy: [{ language: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
    });
    return voices.map((v) => this.toDto(v, ent.plan.voiceTiers)).filter((v) => v.available);
  }

  async get(userId: string, id: string): Promise<VoiceDto> {
    const ent = await this.plans.entitlements(userId);
    const v = await this.prisma.voice.findFirst({ where: { id, enabled: true }, include: { ttsProvider: true } });
    if (!v) throw Errors.notFound('Voice');
    return this.toDto(v, ent.plan.voiceTiers);
  }

  /** Signed URL of the voice sample; generated once with the standard sample text and cached. */
  async sampleUrl(id: string): Promise<{ url: string; text: string }> {
    const v = await this.prisma.voice.findFirst({ where: { id, enabled: true }, include: { ttsProvider: true } });
    if (!v) throw Errors.notFound('Voice');
    const text = v.sampleText || SAMPLE_TEXTS[v.language as LanguageCode]?.[v.profile as VoiceProfile] || SAMPLE_TEXTS.en.calm;
    if (v.sampleKey && (await this.storage.exists(v.sampleKey))) return { url: await this.storage.signedUrl(v.sampleKey), text };

    let pending = this.sampleLocks.get(id);
    if (!pending) {
      pending = this.generateSample(v, text).finally(() => this.sampleLocks.delete(id));
      this.sampleLocks.set(id, pending);
    }
    const key = await pending;
    return { url: await this.storage.signedUrl(key), text };
  }

  async generateSample(v: Voice & { ttsProvider: TtsProvider }, text: string): Promise<string> {
    const model = this.registry.modelFor(v, v.ttsProvider);
    const estimate = (text.length * this.registry.pricingFor(v.ttsProvider, model).usdPerMillionChars) / 1e6;
    if (!v.ttsProvider.enabled || !this.registry.adapter(v.provider).isConfigured() || (await this.budget.wouldExceed(v.ttsProvider, estimate))) {
      throw Errors.unavailable('PROVIDER_UNAVAILABLE', 'This voice is temporarily unavailable');
    }
    const out = await this.pipeline.run({
      text,
      language: v.language as LanguageCode,
      provider: v.provider,
      voice: { providerVoiceId: v.providerVoiceId, model: this.registry.modelFor(v, v.ttsProvider), locale: v.locale, gender: v.gender },
      settings: voiceSettingsSchema.parse(v.defaultSettings ?? {}),
    });
    try {
      const key = StorageKeys.voiceSample(v.id);
      await this.storage.putFile(key, out.audioPath, 'audio/mpeg');
      const old = v.sampleKey;
      await this.prisma.voice.update({ where: { id: v.id }, data: { sampleKey: key, sampleText: text } });
      if (old) await this.storage.delete(old);
      return key;
    } finally {
      await fs.rm(out.workDir, { recursive: true, force: true });
    }
  }
}
