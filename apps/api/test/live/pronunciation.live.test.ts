/**
 * LIVE provider test (opt-in, costs ~600 characters of ElevenLabs credit):
 *   RUN_LIVE_TTS=1 ELEVENLABS_API_KEY=... pnpm --filter @vox/api test:live
 *
 * For each language it synthesises a representative text (diacritics / Cyrillic, numbers,
 * dates, abbreviations, proper names, mixed-language fragments), checks the word timestamps,
 * transcribes the audio back with speech-to-text and computes the word error rate, and checks
 * the forced-alignment fallback against the provider's native timestamps.
 * Audio files and a JSON report are written to test-artifacts/live for human listening.
 */
import { Test } from '@nestjs/testing';
import { mkdirSync, promises as fs, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSpeechScript, LanguageCode, timingDeviationMs, timingsFromWordAlignment, voiceSettingsSchema } from '@vox/shared';
import { AppModule } from '../../src/app.module';
import { TtsPipelineService } from '../../src/tts/tts-pipeline.service';
import { AlignmentService, wordErrorRate } from '../../src/tts/alignment.service';
import { VOICES } from '../../prisma/seed-data';

const live = process.env.RUN_LIVE_TTS === '1' ? describe : describe.skip;
const OUT = resolve('test-artifacts/live');

const CASES: { id: string; language: LanguageCode; voice: string; locale: string; model?: string; text: string; maxWer: number }[] = [
  {
    id: 'pl-diacritics-numbers',
    language: 'pl',
    voice: 'Magdalena',
    locale: 'pl-PL',
    text: 'Zażółć gęślą jaźń. 12 maja 2026 r. o godz. 14:30 prof. Wiśniewski z Łodzi otworzył wystawę w Gdańsku, np. obrazy Matejki.',
    maxWer: 0.2,
  },
  {
    id: 'uk-cyrillic-numbers',
    language: 'uk',
    voice: 'Віра',
    locale: 'uk-UA',
    text: "П'ятниця, 24 серпня 2026 р. О 9:15 у Львові відбудеться зустріч з Ґрицем та Їжаковою щодо ціни 150 гривень.",
    maxWer: 0.2,
  },
  {
    id: 'en-names-numbers',
    language: 'en',
    voice: 'George',
    locale: 'en-GB',
    text: "On 3 March 2026, Dr. Siobhan O'Neill met Joaquin Phoenix in Worcester, e.g. to discuss a deal worth 2.5 million dollars.",
    maxWer: 0.2,
  },
  {
    id: 'pl-mixed-brands',
    language: 'pl',
    voice: 'Adam',
    locale: 'pl-PL',
    text: 'Nowy iPhone i aplikacja Google Maps działają teraz w trybie offline.',
    maxWer: 0.2,
  },
];

live('live pronunciation & sync (ElevenLabs)', () => {
  let pipeline: TtsPipelineService;
  let alignment: AlignmentService;
  let close: () => Promise<void>;
  const report: Record<string, unknown>[] = [];

  beforeAll(async () => {
    mkdirSync(OUT, { recursive: true });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRole('api')] }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    pipeline = app.get(TtsPipelineService);
    alignment = app.get(AlignmentService);
    close = () => app.close();
  });

  afterAll(async () => {
    writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    await close?.();
  });

  for (const c of CASES) {
    it(`${c.id}: natural pronunciation (STT round-trip) and exact word sync`, async () => {
      const v = VOICES.find((x) => x.name === c.voice && x.locale === c.locale && x.tier !== 'premium')!;
      const out = await pipeline.run({
        text: c.text,
        language: c.language,
        provider: 'elevenlabs',
        voice: { providerVoiceId: v.providerVoiceId, model: c.model ?? 'eleven_multilingual_v2', locale: c.locale, gender: v.gender },
        settings: voiceSettingsSchema.parse({}),
      });
      const audio = await fs.readFile(out.audioPath);
      await fs.writeFile(join(OUT, `${c.id}.mp3`), audio);
      await fs.rm(out.workDir, { recursive: true, force: true });

      // 1. timestamps for every caption word, monotonic, within the audio
      expect(out.alignmentSource).toBe('PROVIDER');
      expect(out.words.map((w) => w.text).join(' ')).toBe(c.text);
      for (let i = 1; i < out.words.length; i++) expect(out.words[i]!.start).toBeGreaterThanOrEqual(out.words[i - 1]!.end - 1e-6);
      expect(out.words.at(-1)!.end).toBeLessThanOrEqual(out.durationSec + 0.05);

      // 2. pronunciation: transcribe back and compare with what was meant to be spoken
      const stt = await alignment.transcribe(audio, c.language);
      const wer = wordErrorRate(out.script.spokenText, stt.text);

      // 3. forced alignment (fallback path for providers without timestamps) vs native timestamps
      const fa = await alignment.forcedAlign(audio, 'mp3', out.script.spokenText);
      const script = buildSpeechScript(c.text, { language: c.language });
      const faTimings = timingsFromWordAlignment(script, fa, { firstWord: 0, lastWord: script.words.length - 1 });
      const deviation = timingDeviationMs(out.words, faTimings);

      report.push({ id: c.id, language: c.language, voice: c.voice, durationSec: out.durationSec, spoken: out.script.spokenText, transcript: stt.text, wer, forcedAlignmentDeviationMs: deviation });
      // eslint-disable-next-line no-console
      console.log(`[${c.id}] WER=${wer} FA-deviation=${deviation}ms\n  spoken:     ${out.script.spokenText}\n  transcript: ${stt.text}`);
      expect(wer).toBeLessThanOrEqual(c.maxWer);
      expect(deviation).toBeLessThan(200);
    });
  }
});
