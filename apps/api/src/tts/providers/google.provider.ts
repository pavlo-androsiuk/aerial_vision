import { Inject, Injectable } from '@nestjs/common';
import { clampToCapability, PROVIDER_CAPABILITIES, TimedToken, xmlEscapeChar } from '@vox/shared';
import { ENV } from '../../config/config.module';
import { Env } from '../../config/env';
import { providerFetch, SynthesisRequest, SynthesisResult, TtsProviderAdapter } from './provider.types';

interface GoogleResponse {
  audioContent: string;
  timepoints?: { markName: string; timeSeconds: number }[];
}

/**
 * Google Cloud Text-to-Speech (v1beta1). Word timing: an SSML <mark/> is placed before every
 * spoken word and `enableTimePointing: SSML_MARK` returns the time of each mark.
 * Voices: Neural2 / WaveNet / Studio (SSML capable). Chirp 3 HD voices do not support marks and
 * fall back to forced alignment.
 */
@Injectable()
export class GoogleTtsProvider implements TtsProviderAdapter {
  readonly id = 'google' as const;
  readonly displayName = 'Google Cloud TTS';
  readonly capabilities = PROVIDER_CAPABILITIES.google;

  constructor(@Inject(ENV) private readonly env: Env) {}

  isConfigured(): boolean {
    return !!this.env.GOOGLE_TTS_API_KEY;
  }

  buildSsml(req: SynthesisRequest): { ssml: string; words: string[] } {
    const { script, chunk } = req;
    const pauses = new Map(script.pauses.filter((p) => p.at >= chunk.start && p.at <= chunk.end).map((p) => [p.at, p.seconds]));
    const text = script.spokenText;
    const parts: string[] = ['<speak>'];
    const words: string[] = [];
    const re = /\S+/gu;
    re.lastIndex = chunk.start;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) && m.index < chunk.end) {
      const pause = pauses.get(m.index);
      if (pause) parts.push(`<break time="${Math.round(pause * 1000)}ms"/>`);
      parts.push(`<mark name="w${words.length}"/>${[...m[0]].map(xmlEscapeChar).join('')} `);
      words.push(m[0]);
    }
    const tail = pauses.get(chunk.end);
    if (tail && chunk.end === text.length) parts.push(`<break time="${Math.round(tail * 1000)}ms"/>`);
    parts.push('</speak>');
    return { ssml: parts.join(''), words };
  }

  async synthesize(req: SynthesisRequest): Promise<SynthesisResult> {
    const { ssml, words } = this.buildSsml(req);
    const isChirp = /chirp/i.test(req.voice.providerVoiceId);
    const res = await providerFetch(this.id, `https://texttospeech.googleapis.com/v1beta1/text:synthesize?key=${encodeURIComponent(this.env.GOOGLE_TTS_API_KEY!)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: req.signal,
      body: JSON.stringify({
        input: { ssml },
        voice: { languageCode: req.voice.locale, name: req.voice.providerVoiceId },
        audioConfig: {
          audioEncoding: 'MP3',
          speakingRate: clampToCapability(req.settings.speed, this.capabilities.speed, 1),
          ...(isChirp ? {} : { pitch: clampToCapability(req.settings.pitch, this.capabilities.pitch, 0) }),
          sampleRateHertz: 44100,
        },
        enableTimePointing: isChirp ? [] : ['SSML_MARK'],
      }),
    });
    const json = (await res.json()) as GoogleResponse;
    const audio = Buffer.from(json.audioContent, 'base64');
    const tps = (json.timepoints ?? []).slice().sort((a, b) => a.timeSeconds - b.timeSeconds);
    if (!tps.length) return { audio, format: 'mp3' };
    const tokens: TimedToken[] = tps.map((tp, i) => {
      const idx = Number(tp.markName.slice(1));
      const next = tps[i + 1];
      return { text: words[idx] ?? '', start: tp.timeSeconds, end: next ? next.timeSeconds : tp.timeSeconds + 0.4 };
    });
    return { audio, format: 'mp3', alignment: { kind: 'words', data: tokens } };
  }
}
