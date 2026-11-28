import { Injectable } from '@nestjs/common';
import type { LanguageCode, ProviderId } from '@vox/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AzureTtsProvider } from './providers/azure.provider';
import { ElevenLabsProvider } from './providers/elevenlabs.provider';
import { GoogleTtsProvider } from './providers/google.provider';
import { OpenAiTtsProvider } from './providers/openai.provider';
import { TtsProviderAdapter } from './providers/provider.types';
import type { TtsProvider, Voice } from '../generated/prisma/client';

export interface ModelPricing {
  usdPerMillionChars: number;
  creditMultiplier: number;
}

/**
 * Registry of TTS providers. Swapping or adding a provider only requires a new adapter here –
 * the rest of the app talks to the `TtsProviderAdapter` interface. Provider settings (enabled,
 * per-language priority, model per language, pricing) live in the database and are edited in the
 * admin panel.
 */
@Injectable()
export class ProviderRegistry {
  private readonly adapters: Map<ProviderId, TtsProviderAdapter>;

  constructor(
    private readonly prisma: PrismaService,
    eleven: ElevenLabsProvider,
    google: GoogleTtsProvider,
    azure: AzureTtsProvider,
    openai: OpenAiTtsProvider,
  ) {
    this.adapters = new Map<ProviderId, TtsProviderAdapter>([
      [eleven.id, eleven],
      [google.id, google],
      [azure.id, azure],
      [openai.id, openai],
    ]);
  }

  adapter(id: string): TtsProviderAdapter {
    const a = this.adapters.get(id as ProviderId);
    if (!a) throw new Error(`Unknown TTS provider: ${id}`);
    return a;
  }

  /** Overrides an adapter (used by tests and for plugging in custom providers). */
  register(adapter: TtsProviderAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  all(): TtsProviderAdapter[] {
    return [...this.adapters.values()];
  }

  async providerRow(id: string): Promise<TtsProvider | null> {
    return this.prisma.ttsProvider.findUnique({ where: { id } });
  }

  async isUsable(id: string): Promise<boolean> {
    const row = await this.providerRow(id);
    return !!row?.enabled && this.adapter(id).isConfigured();
  }

  modelFor(voice: Pick<Voice, 'providerModel' | 'language'>, provider: TtsProvider): string {
    if (voice.providerModel) return voice.providerModel;
    const models = (provider.defaultModels ?? {}) as Record<string, string>;
    return models[voice.language] ?? Object.values(models)[0] ?? 'default';
  }

  pricingFor(provider: TtsProvider, model: string): ModelPricing {
    const pricing = (provider.pricing ?? {}) as unknown as Record<string, ModelPricing>;
    return pricing[model] ?? pricing['default'] ?? { usdPerMillionChars: 100, creditMultiplier: 1 };
  }

  /**
   * When a voice's provider is disabled, unconfigured or down, find the closest voice
   * (same language/locale, gender and profile) on another usable provider, ordered by the
   * per-language provider priority and evaluation score.
   */
  async findFallbackVoice(voice: Voice, excludeProviders: string[] = []): Promise<Voice | null> {
    const candidates = await this.prisma.voice.findMany({
      where: { enabled: true, language: voice.language, gender: voice.gender, provider: { notIn: [voice.provider, ...excludeProviders] } },
      include: { ttsProvider: true },
    });
    const usable = candidates.filter((c) => c.ttsProvider.enabled && this.adapter(c.provider).isConfigured());
    const prio = (c: (typeof usable)[number]) => ((c.ttsProvider.priority ?? {}) as Record<string, number>)[voice.language as LanguageCode] ?? 50;
    usable.sort(
      (a, b) =>
        Number(b.locale === voice.locale) - Number(a.locale === voice.locale) ||
        Number(b.profile === voice.profile) - Number(a.profile === voice.profile) ||
        prio(a) - prio(b) ||
        (b.qualityScore ?? 0) - (a.qualityScore ?? 0),
    );
    return usable[0] ?? null;
  }
}
