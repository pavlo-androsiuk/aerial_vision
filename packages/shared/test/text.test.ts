import { describe, expect, it } from 'vitest';
import {
  analyzeText,
  buildSpeechScript,
  chunkScript,
  detectLanguage,
  findMixedLanguageSegments,
  parseMarkup,
  renderProviderInput,
  stripMarkup,
  xmlEscapeChar,
} from '../src';

describe('detectLanguage', () => {
  it('detects Polish with diacritics', () => {
    const d = detectLanguage('Zażółć gęślą jaźń. Dzisiaj jest piękny dzień, a my nagrywamy lektora.');
    expect(d.language).toBe('pl');
    expect(d.script).toBe('latin');
    expect(d.confidence).toBeGreaterThan(0.4);
  });

  it('detects Polish without diacritics via stop-words', () => {
    expect(detectLanguage('To jest bardzo dobry pomysl i nie ma co czekac na jutro').language).toBe('pl');
  });

  it('detects Ukrainian', () => {
    const d = detectLanguage("Привіт! Це п'ятий випуск нашої програми, і сьогодні ми говоримо про їжу та ґрунт.");
    expect(d.language).toBe('uk');
    expect(d.script).toBe('cyrillic');
  });

  it('detects English', () => {
    expect(detectLanguage('The quick brown fox jumps over the lazy dog and this is a test of the system.').language).toBe('en');
  });

  it('recognises Russian so the UI can warn', () => {
    expect(detectLanguage('Это был очень хороший день, и мы ещё вернёмся сюда.').language).toBe('ru');
  });

  it('returns unknown for digits only', () => {
    expect(detectLanguage('123 456 !!!').language).toBe('unknown');
  });

  it('finds sentences in another language', () => {
    const text = 'Dzisiaj nagrywamy materiał o podróżach. This sentence is clearly written in English for the test. I wracamy do polskiego.';
    const seg = findMixedLanguageSegments(text, 'pl');
    expect(seg).toHaveLength(1);
    expect(seg[0]!.language).toBe('en');
  });
});

describe('markup', () => {
  it('parses pauses in several notations', () => {
    const segs = parseMarkup('Raz [pause:1.5s] dwa [pauza 500ms] trzy [пауза 2]');
    const pauses = segs.filter((s) => s.type === 'pause').map((s) => (s as { seconds: number }).seconds);
    expect(pauses).toEqual([1.5, 0.5, 2]);
  });

  it('caps pauses at 5 seconds', () => {
    const segs = parseMarkup('a [pause:30s] b');
    expect(segs[1]).toEqual({ type: 'pause', seconds: 5 });
  });

  it('parses emphasis and pronunciation overrides', () => {
    const segs = parseMarkup('Kupiłem *nowy* {iPhone|ajfon} wczoraj');
    expect(segs).toContainEqual({ type: 'text', text: 'nowy', emphasized: true });
    expect(segs).toContainEqual({ type: 'text', text: 'iPhone', emphasized: false, spoken: 'ajfon' });
    expect(stripMarkup('Kupiłem *nowy* {iPhone|ajfon} [pause:1s] wczoraj')).toBe('Kupiłem nowy iPhone wczoraj');
  });
});

describe('buildSpeechScript', () => {
  it('keeps display words while changing spoken text via the dictionary', () => {
    const s = buildSpeechScript('Raport WHO, opublikowany dziś.', {
      language: 'pl',
      dictionary: [{ term: 'WHO', replacement: 'dablju ejcz ou' }],
    });
    expect(s.words.map((w) => w.text)).toEqual(['Raport', 'WHO,', 'opublikowany', 'dziś.']);
    expect(s.spokenText).toBe('Raport dablju ejcz ou, opublikowany dziś.');
    const who = s.words[1]!;
    expect(s.spokenText.slice(who.spokenStart, who.spokenEnd)).toBe('dablju ejcz ou,');
    expect(s.words[3]!.sentenceEnd).toBe(true);
  });

  it('matches multi-word dictionary phrases and groups them', () => {
    const s = buildSpeechScript('Lecimy do New York jutro', {
      language: 'pl',
      dictionary: [{ term: 'New York', replacement: 'nju jork' }],
    });
    expect(s.spokenText).toBe('Lecimy do nju jork jutro');
    expect(s.words[2]!.group).toBe(s.words[3]!.group);
    expect(s.words[2]!.spokenStart).toBe(s.words[3]!.spokenStart);
  });

  it('expands unambiguous abbreviations only in spoken text', () => {
    const s = buildSpeechScript('Owoce, np. jabłka, kosztują ok. 5 zł. W 2024 r. było inaczej.', { language: 'pl' });
    expect(s.spokenText).toContain('na przykład jabłka');
    expect(s.spokenText).toContain('około 5');
    expect(s.spokenText).toContain('2024 roku było');
    expect(s.words.map((w) => w.text)).toContain('np.');
  });

  it('does not treat mid-sentence abbreviations as sentence ends', () => {
    const s = buildSpeechScript('Owoce, np. jabłka, są zdrowe. Koniec', { language: 'pl' });
    expect(s.words.find((w) => w.text === 'np.')!.sentenceEnd).toBe(false);
    expect(s.words.find((w) => w.text === 'zdrowe.')!.sentenceEnd).toBe(true);
  });

  it('does not expand "r." when not after a number', () => {
    const s = buildSpeechScript('To jest r. testowy', { language: 'pl' });
    expect(s.spokenText).toBe('To jest r. testowy');
  });

  it('expands Ukrainian and English abbreviations', () => {
    expect(buildSpeechScript('Фрукти, напр. яблука.', { language: 'uk' }).spokenText).toContain('наприклад');
    expect(buildSpeechScript('Fruit, e.g. apples, etc. Then Dr. Smith.', { language: 'en' }).spokenText).toBe(
      'Fruit, for example apples, et cetera. Then Doctor Smith.',
    );
  });

  it('anchors pauses at the following word and merges stray punctuation', () => {
    const s = buildSpeechScript('Pierwsze — zdanie. [pause:1.2s] Drugie zdanie.', { language: 'pl' });
    expect(s.words[0]!.text).toBe('Pierwsze —');
    expect(s.pauses).toHaveLength(1);
    const drugie = s.words.find((w) => w.text === 'Drugie')!;
    expect(s.pauses[0]!.at).toBe(drugie.spokenStart);
    expect(drugie.pauseBefore).toBe(1.2);
  });

  it('supports explicit inline overrides', () => {
    const s = buildSpeechScript('Nowy {iPhone 17|ajfon siedemnaście} jest drogi', { language: 'pl' });
    expect(s.words.map((w) => w.text)).toEqual(['Nowy', 'iPhone', '17', 'jest', 'drogi']);
    expect(s.spokenText).toBe('Nowy ajfon siedemnaście jest drogi');
  });
});

describe('renderProviderInput', () => {
  const script = buildSpeechScript('A & B [pause:1s] <tag> koniec', { language: 'pl', expandAbbreviations: false });

  it('inserts provider pause tags and keeps a char map', () => {
    const input = renderProviderInput(script, 0, script.spokenText.length, { renderPause: (s) => `<break time="${s}s" />` });
    expect(input.text).toContain('<break time="1s" />');
    for (let i = 0; i < input.text.length; i++) {
      const m = input.map[i]!;
      if (m >= 0) expect(script.spokenText[m]).toBe(input.text[i]);
    }
  });

  it('xml-escapes for SSML while mapping escapes to the source char', () => {
    const input = renderProviderInput(script, 0, script.spokenText.length, {
      renderPause: (s) => `<break time="${Math.round(s * 1000)}ms"/>`,
      escapeChar: xmlEscapeChar,
      prefix: '<speak>',
      suffix: '</speak>',
    });
    expect(input.text.startsWith('<speak>A &amp; B')).toBe(true);
    expect(input.text).toContain('&lt;tag&gt;');
    const ampIdx = input.text.indexOf('&amp;');
    expect(input.map[ampIdx]).toBe(script.spokenText.indexOf('&'));
  });
});

describe('chunkScript', () => {
  it('splits on sentence boundaries under the limit', () => {
    const sentence = 'To jest zdanie testowe numer jeden, które ma kilka słów. ';
    const text = sentence.repeat(40);
    const s = buildSpeechScript(text, { language: 'pl' });
    const chunks = chunkScript(s, 400);
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) {
      expect(c.end - c.start).toBeLessThanOrEqual(400);
      expect(s.words[c.lastWord]!.sentenceEnd).toBe(true);
    }
    // contiguous and complete
    expect(chunks[0]!.firstWord).toBe(0);
    expect(chunks[chunks.length - 1]!.lastWord).toBe(s.words.length - 1);
    for (let i = 1; i < chunks.length; i++) expect(chunks[i]!.firstWord).toBe(chunks[i - 1]!.lastWord + 1);
  });

  it('falls back to word boundaries for very long sentences', () => {
    const s = buildSpeechScript('słowo '.repeat(300), { language: 'pl' });
    const chunks = chunkScript(s, 100);
    expect(chunks.every((c) => c.end - c.start <= 100)).toBe(true);
  });
});

describe('analyzeText', () => {
  it('counts billable chars, estimates duration and warns about mismatch', () => {
    const a = analyzeText('The quick brown fox jumps over the lazy dog and this is a test.', { selectedLanguage: 'pl', maxChars: 20 });
    expect(a.billableChars).toBeGreaterThan(50);
    expect(a.estimatedDurationSec).toBeGreaterThan(2);
    const codes = a.warnings.map((w) => w.code);
    expect(codes).toContain('TOO_LONG');
    expect(codes).toContain('LANGUAGE_MISMATCH');
    expect(a.suggestedLanguage).toBe('en');
  });

  it('adds pause time to the estimate', () => {
    const a = analyzeText('Raz dwa [pause:3s] trzy', { selectedLanguage: 'pl' });
    expect(a.pauseSeconds).toBe(3);
    expect(a.estimatedDurationSec).toBeGreaterThan(3);
  });
});
