import { Inject, Injectable } from '@nestjs/common';
import { PROVIDER_CAPABILITIES, renderProviderInput, xmlEscapeChar } from '@vox/shared';
import { ENV } from '../../config/config.module';
import { Env } from '../../config/env';
import { providerFetch, SynthesisRequest, SynthesisResult, TtsProviderAdapter } from './provider.types';

/**
 * Azure AI Speech (REST). Neural voices per locale (pl-PL, uk-UA, en-US, en-GB).
 * The REST endpoint does not return word boundaries, so word timing comes from forced alignment.
 */
@Injectable()
export class AzureTtsProvider implements TtsProviderAdapter {
  readonly id = 'azure' as const;
  readonly displayName = 'Azure AI Speech';
  readonly capabilities = PROVIDER_CAPABILITIES.azure;

  constructor(@Inject(ENV) private readonly env: Env) {}

  isConfigured(): boolean {
    return !!this.env.AZURE_SPEECH_KEY;
  }

  buildSsml(req: SynthesisRequest): string {
    const rate = Math.round((req.settings.speed - 1) * 100);
    const pitch = Math.round(req.settings.pitch);
    const input = renderProviderInput(req.script, req.chunk.start, req.chunk.end, {
      renderPause: (s) => `<break time="${Math.round(s * 1000)}ms"/>`,
      escapeChar: xmlEscapeChar,
    });
    const lang = req.voice.locale;
    return (
      `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}">` +
      `<voice name="${req.voice.providerVoiceId}"><lang xml:lang="${lang}">` +
      `<prosody rate="${rate >= 0 ? '+' : ''}${rate}%" pitch="${pitch >= 0 ? '+' : ''}${pitch}st">${input.text}</prosody>` +
      `</lang></voice></speak>`
    );
  }

  async synthesize(req: SynthesisRequest): Promise<SynthesisResult> {
    const res = await providerFetch(this.id, `https://${this.env.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      signal: req.signal,
      headers: {
        'Ocp-Apim-Subscription-Key': this.env.AZURE_SPEECH_KEY!,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-96kbitrate-mono-mp3',
        'User-Agent': 'vox-studio-api',
      },
      body: this.buildSsml(req),
    });
    return { audio: Buffer.from(await res.arrayBuffer()), format: 'mp3' };
  }
}
