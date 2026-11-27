import { buildSpeechScript, chunkScript, voiceSettingsSchema } from '@vox/shared';
import { loadEnv } from '../../src/config/env';
import { ElevenLabsProvider, splitPause } from '../../src/tts/providers/elevenlabs.provider';
import { GoogleTtsProvider } from '../../src/tts/providers/google.provider';
import { AzureTtsProvider } from '../../src/tts/providers/azure.provider';
import { ProviderError, providerFetch } from '../../src/tts/providers/provider.types';
import { wordErrorRate } from '../../src/tts/alignment.service';

const env = () => loadEnv({ ...process.env, ELEVENLABS_API_KEY: 'k', GOOGLE_TTS_API_KEY: 'g', AZURE_SPEECH_KEY: 'a' });
const settings = voiceSettingsSchema.parse({ speed: 1.5, pitch: 3 });

function request(text: string, language: 'pl' | 'uk' | 'en' = 'pl') {
  const script = buildSpeechScript(text, { language });
  const chunk = chunkScript(script, 2500)[0]!;
  return { script, chunk, language, voice: { providerVoiceId: 'VOICE', model: 'eleven_multilingual_v2', locale: 'pl-PL', gender: 'female' }, settings };
}

afterEach(() => jest.restoreAllMocks());

describe('ElevenLabsProvider', () => {
  it('sends language_code, clamps speed, renders pauses and maps char timestamps', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    jest.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
      const body = JSON.parse(String(init!.body));
      calls.push({ url: String(url), body });
      const chars = [...String(body.text)];
      return new Response(
        JSON.stringify({
          audio_base64: Buffer.from('ID3').toString('base64'),
          alignment: { characters: chars, character_start_times_seconds: chars.map((_, i) => i * 0.05), character_end_times_seconds: chars.map((_, i) => i * 0.05 + 0.05) },
        }),
        { status: 200, headers: { 'request-id': 'req-1' } },
      );
    });
    const p = new ElevenLabsProvider(env());
    const res = await p.synthesize({ ...request('Raz dwa [pause:4s] trzy'), previousText: 'Poprzednie zdanie.' });
    expect(calls[0]!.url).toContain('/v1/text-to-speech/VOICE/with-timestamps');
    expect(calls[0]!.body.language_code).toBe('pl');
    expect((calls[0]!.body.voice_settings as { speed: number }).speed).toBe(1.2);
    expect(calls[0]!.body.text).toBe('Raz dwa  <break time="3.0s" /> <break time="1.0s" /> trzy');
    expect(calls[0]!.body.previous_text).toBe('Poprzednie zdanie.');
    expect(res.requestId).toBe('req-1');
    expect(res.alignment?.kind).toBe('chars');
  });

  it('marks 429 and 5xx as retryable, 401 as auth error', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('busy', { status: 429 }));
    await expect(providerFetch('elevenlabs', 'https://x', {})).rejects.toMatchObject({ retryable: true, code: 'PROVIDER_RATE_LIMIT' });
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('no', { status: 401 }));
    await expect(providerFetch('elevenlabs', 'https://x', {})).rejects.toMatchObject({ retryable: false, code: 'PROVIDER_AUTH' });
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('ECONNRESET'));
    await expect(providerFetch('elevenlabs', 'https://x', {})).rejects.toBeInstanceOf(ProviderError);
  });

  it('splits long pauses into provider-sized breaks', () => {
    expect(splitPause(7, 3)).toEqual([3, 3, 1]);
  });
});

describe('GoogleTtsProvider', () => {
  it('places an SSML mark before every word and escapes XML', () => {
    const p = new GoogleTtsProvider(env());
    const { ssml, words } = p.buildSsml(request('Tom & Jerry [pause:1s] <3'));
    expect(words).toEqual(['Tom', '&', 'Jerry', '<3']);
    expect(ssml).toBe('<speak><mark name="w0"/>Tom <mark name="w1"/>&amp; <mark name="w2"/>Jerry <break time="1000ms"/><mark name="w3"/>&lt;3 </speak>');
  });

  it('converts timepoints into word tokens', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ audioContent: 'SUQz', timepoints: [{ markName: 'w1', timeSeconds: 0.4 }, { markName: 'w0', timeSeconds: 0 }] }), { status: 200 }),
    );
    const res = await new GoogleTtsProvider(env()).synthesize(request('Dzień dobry'));
    expect(res.alignment).toEqual({ kind: 'words', data: [{ text: 'Dzień', start: 0, end: 0.4 }, { text: 'dobry', start: 0.4, end: 0.8 }] });
  });
});

describe('AzureTtsProvider', () => {
  it('builds SSML with locale, prosody and escaped text', () => {
    const ssml = new AzureTtsProvider(env()).buildSsml({ ...request('A & B'), voice: { providerVoiceId: 'pl-PL-ZofiaNeural', model: 'neural', locale: 'pl-PL', gender: 'female' } });
    expect(ssml).toContain('xml:lang="pl-PL"');
    expect(ssml).toContain('<voice name="pl-PL-ZofiaNeural">');
    expect(ssml).toContain('rate="+50%" pitch="+3st"');
    expect(ssml).toContain('A &amp; B');
  });
});

describe('wordErrorRate', () => {
  it('is case and punctuation insensitive', () => {
    expect(wordErrorRate('Dzień dobry, świecie!', 'dzień dobry świecie')).toBe(0);
    expect(wordErrorRate('raz dwa trzy cztery', 'raz trzy cztery pięć')).toBe(0.5);
    expect(wordErrorRate('Привіт світе', "привіт світе")).toBe(0);
  });

  it('accepts numbers and abbreviations read out as words', () => {
    const ref = 'Spotkanie 12 maja o godz. 14:30 w Łodzi.';
    const hyp = 'Spotkanie dwunastego maja o godzinie czternastej trzydzieści w Łodzi.';
    expect(wordErrorRate(ref, hyp)).toBe(0);
    expect(wordErrorRate(ref, hyp, false)).toBeGreaterThan(0.4);
    expect(wordErrorRate('Mam 3 koty.', 'Mam trzy psy.')).toBeCloseTo(0.333, 2);
  });
});

describe('env validation', () => {
  it('rejects insecure production configuration', () => {
    expect(() => loadEnv({ ...process.env, NODE_ENV: 'production', MAIL_TRANSPORT: 'log', PUBLIC_API_URL: 'http://api' })).toThrow(/MAIL_TRANSPORT[\s\S]*PUBLIC_API_URL/);
  });
});
