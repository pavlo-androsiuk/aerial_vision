import { Inject, Injectable } from '@nestjs/common';
import { clampToCapability, LANGUAGE_META, PROVIDER_CAPABILITIES } from '@vox/shared';
import { ENV } from '../../config/config.module';
import { Env } from '../../config/env';
import { providerFetch, SynthesisRequest, SynthesisResult, TtsProviderAdapter } from './provider.types';

/**
 * OpenAI speech (gpt-4o-mini-tts / tts-1-hd). Voices are multilingual (not native per language),
 * so they are seeded disabled by default; enable them only after an evaluation confirms the
 * accent quality for a language. No word timestamps – forced alignment is used.
 */
@Injectable()
export class OpenAiTtsProvider implements TtsProviderAdapter {
  readonly id = 'openai' as const;
  readonly displayName = 'OpenAI TTS';
  readonly capabilities = PROVIDER_CAPABILITIES.openai;

  constructor(@Inject(ENV) private readonly env: Env) {}

  isConfigured(): boolean {
    return !!this.env.OPENAI_API_KEY;
  }

  async synthesize(req: SynthesisRequest): Promise<SynthesisResult> {
    const text = req.script.spokenText.slice(req.chunk.start, req.chunk.end);
    const lang = LANGUAGE_META[req.language].label;
    const body: Record<string, unknown> = {
      model: req.voice.model,
      voice: req.voice.providerVoiceId,
      input: text,
      response_format: 'mp3',
      speed: clampToCapability(req.settings.speed, this.capabilities.speed, 1),
    };
    if (req.voice.model.startsWith('gpt-')) {
      body.instructions = `Read the text in ${lang} (${req.voice.locale}) with native pronunciation, natural intonation and clear articulation. Do not translate.`;
    }
    const res = await providerFetch(this.id, 'https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      signal: req.signal,
      headers: { Authorization: `Bearer ${this.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { audio: Buffer.from(await res.arrayBuffer()), format: 'mp3' };
  }
}
