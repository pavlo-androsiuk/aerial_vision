import { Inject, Injectable } from '@nestjs/common';
import type { TimedToken } from '@vox/shared';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';
import { providerFetch } from './providers/provider.types';

/**
 * Forced alignment: given the generated audio and the exact spoken text, returns word
 * timestamps. Used for providers that do not return timestamps themselves (Azure, OpenAI,
 * Google Chirp). Backed by the ElevenLabs Forced Alignment API.
 *
 * Also exposes speech-to-text (ElevenLabs Scribe) which the voice-quality evaluation uses to
 * measure intelligibility (word error rate of a TTS → STT round trip).
 */
@Injectable()
export class AlignmentService {
  constructor(@Inject(ENV) private readonly env: Env) {}

  isAvailable(): boolean {
    return this.env.FORCED_ALIGNMENT_PROVIDER === 'elevenlabs' && !!this.env.ELEVENLABS_API_KEY;
  }

  async forcedAlign(audio: Buffer, format: 'mp3' | 'wav', text: string, signal?: AbortSignal): Promise<TimedToken[]> {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio)], { type: format === 'mp3' ? 'audio/mpeg' : 'audio/wav' }), `audio.${format}`);
    form.append('text', text);
    const res = await providerFetch('elevenlabs', `${this.env.ELEVENLABS_BASE_URL}/v1/forced-alignment`, {
      method: 'POST',
      headers: { 'xi-api-key': this.env.ELEVENLABS_API_KEY! },
      body: form,
      signal,
    });
    const json = (await res.json()) as { words?: { text: string; start: number; end: number }[] };
    return (json.words ?? []).filter((w) => w.text.trim()).map((w) => ({ text: w.text, start: w.start, end: w.end }));
  }

  async transcribe(audio: Buffer, language: string): Promise<{ text: string; words: TimedToken[] }> {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio)], { type: 'audio/mpeg' }), 'audio.mp3');
    form.append('model_id', 'scribe_v1');
    form.append('language_code', language);
    form.append('tag_audio_events', 'false');
    form.append('timestamps_granularity', 'word');
    const res = await providerFetch('elevenlabs', `${this.env.ELEVENLABS_BASE_URL}/v1/speech-to-text`, {
      method: 'POST',
      headers: { 'xi-api-key': this.env.ELEVENLABS_API_KEY! },
      body: form,
      timeoutMs: 180_000,
    });
    const json = (await res.json()) as { text: string; words?: { text: string; start: number; end: number; type?: string }[] };
    return {
      text: json.text,
      words: (json.words ?? []).filter((w) => (w.type ?? 'word') === 'word').map((w) => ({ text: w.text, start: w.start, end: w.end })),
    };
  }
}

/**
 * Word error rate between a reference and a hypothesis (case/punctuation insensitive).
 *
 * With `flexible` (default), reference tokens that are numbers ("14:30", "2026") or short
 * abbreviations ("godz.", "Dr.") may match 0–6 hypothesis words at no cost, because a correct
 * reading is transcribed as words ("czternastej trzydzieści", "Doctor") – the metric should
 * measure mispronunciations, not number formatting.
 */
export function wordErrorRate(reference: string, hypothesis: string, flexible = true): number {
  const norm = (w: string) => w.toLowerCase().replace(/[’ʼ]/g, "'").replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '');
  const refRaw = reference.split(/\s+/u).filter((w) => norm(w));
  const r = refRaw.map((w, i) => ({
    w: norm(w),
    wild: flexible && (/\d/u.test(w) || (/^\p{L}{1,5}\.$/u.test(w) && i < refRaw.length - 1)),
  }));
  const h = hypothesis.split(/[\s]+/u).map(norm).filter(Boolean);
  if (!r.length) return h.length ? 1 : 0;
  const INF = 1e9;
  // dp[i][j] = min edits aligning r[0..i) with h[0..j)
  const dp: number[][] = Array.from({ length: r.length + 1 }, () => new Array(h.length + 1).fill(INF));
  dp[0]![0] = 0;
  for (let j = 1; j <= h.length; j++) dp[0]![j] = j;
  for (let i = 1; i <= r.length; i++) {
    const tok = r[i - 1]!;
    for (let j = 0; j <= h.length; j++) {
      let best = dp[i - 1]![j]! + (tok.wild ? 0 : 1); // deletion (wildcards may match nothing)
      if (j > 0) {
        best = Math.min(best, dp[i]![j - 1]! + 1); // insertion
        best = Math.min(best, dp[i - 1]![j - 1]! + (tok.w === h[j - 1] || tok.wild ? 0 : 1)); // match/substitution
        if (tok.wild) for (let k = 2; k <= Math.min(6, j); k++) best = Math.min(best, dp[i - 1]![j - k]!);
      }
      dp[i]![j] = best;
    }
  }
  return Math.round((dp[r.length]![h.length]! / r.length) * 1000) / 1000;
}
