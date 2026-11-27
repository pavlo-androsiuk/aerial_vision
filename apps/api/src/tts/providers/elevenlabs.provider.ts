import { Inject, Injectable } from '@nestjs/common';
import { clampToCapability, PROVIDER_CAPABILITIES, renderProviderInput } from '@vox/shared';
import { ENV } from '../../config/config.module';
import { Env } from '../../config/env';
import { providerFetch, SynthesisRequest, SynthesisResult, TtsProviderAdapter } from './provider.types';

interface ElevenTimestampsResponse {
  audio_base64: string;
  alignment?: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] } | null;
}

/**
 * ElevenLabs – `POST /v1/text-to-speech/{voice}/with-timestamps` returns MP3 plus character-level
 * timestamps, which give exact word sync for captions. `language_code` locks the language so a
 * Polish text is never read with an English accent; request stitching keeps prosody natural
 * across chunks of long texts.
 */
@Injectable()
export class ElevenLabsProvider implements TtsProviderAdapter {
  readonly id = 'elevenlabs' as const;
  readonly displayName = 'ElevenLabs';
  readonly capabilities = PROVIDER_CAPABILITIES.elevenlabs;

  constructor(@Inject(ENV) private readonly env: Env) {}

  isConfigured(): boolean {
    return !!this.env.ELEVENLABS_API_KEY;
  }

  async synthesize(req: SynthesisRequest): Promise<SynthesisResult> {
    const input = renderProviderInput(req.script, req.chunk.start, req.chunk.end, {
      // ElevenLabs supports SSML-like break tags up to 3 s; longer pauses are split.
      renderPause: (s) => splitPause(s, 3).map((x) => `<break time="${x.toFixed(1)}s" />`).join(' '),
    });
    const body: Record<string, unknown> = {
      text: input.text,
      model_id: req.voice.model,
      language_code: req.language,
      voice_settings: {
        stability: req.settings.stability,
        similarity_boost: req.settings.similarity,
        style: req.settings.style,
        use_speaker_boost: true,
        speed: clampToCapability(req.settings.speed, this.capabilities.speed, 1),
      },
      apply_text_normalization: 'auto',
    };
    if (req.previousRequestIds?.length) body.previous_request_ids = req.previousRequestIds.slice(-3);
    else if (req.previousText) body.previous_text = req.previousText.slice(-500);
    if (req.nextText) body.next_text = req.nextText.slice(0, 500);

    const res = await providerFetch(
      this.id,
      `${this.env.ELEVENLABS_BASE_URL}/v1/text-to-speech/${encodeURIComponent(req.voice.providerVoiceId)}/with-timestamps?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: { 'xi-api-key': this.env.ELEVENLABS_API_KEY!, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        signal: req.signal,
      },
    );
    const requestId = res.headers.get('request-id') ?? undefined;
    const json = (await res.json()) as ElevenTimestampsResponse;
    const audio = Buffer.from(json.audio_base64, 'base64');
    const a = json.alignment;
    return {
      audio,
      format: 'mp3',
      requestId,
      alignment: a
        ? { kind: 'chars', input, data: { characters: a.characters, starts: a.character_start_times_seconds, ends: a.character_end_times_seconds } }
        : undefined,
    };
  }
}

export function splitPause(seconds: number, max: number): number[] {
  const out: number[] = [];
  let left = seconds;
  while (left > 0.001) {
    const x = Math.min(max, left);
    out.push(x);
    left -= x;
  }
  return out;
}
