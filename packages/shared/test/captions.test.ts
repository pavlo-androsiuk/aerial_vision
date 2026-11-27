import { describe, expect, it } from 'vitest';
import fixture from './fixtures/elevenlabs-pl-alignment.json';
import {
  applyWordEdits,
  assColor,
  assTime,
  buildAss,
  buildCaptionPages,
  buildSpeechScript,
  buildSrt,
  buildVtt,
  CAPTION_PRESETS,
  computeCaptionLayout,
  estimateTimings,
  finalizeTimings,
  getCaptionFrame,
  getCaptionPreset,
  pageIntervals,
  paginateCaptions,
  pickKeywords,
  renderProviderInput,
  resolveCaptionStyle,
  timingsFromCharAlignment,
  timingsFromWordAlignment,
  WordTiming,
} from '../src';

const renderPause = (s: number) => `<break time="${s}s" />`;

function syntheticWords(texts: string[], wordDur = 0.3, gap = 0.05): WordTiming[] {
  let t = 0;
  return texts.map((text, i) => {
    const w = { i, text, start: t, end: t + wordDur, sentenceEnd: /[.!?]$/.test(text) || undefined };
    t += wordDur + gap;
    return w;
  });
}

describe('alignment – real ElevenLabs response (PL)', () => {
  const script = buildSpeechScript(fixture.input, { language: 'pl' });
  const input = renderProviderInput(script, 0, script.spokenText.length, { renderPause });

  it('maps character timestamps to caption words', () => {
    const t = timingsFromCharAlignment(script, input, fixture.alignment, { firstWord: 0, lastWord: script.words.length - 1 });
    expect(t.map((w) => w.text)).toEqual(['Dzień', 'dobry,', 'mówi', 'Vox', 'Studio.']);
    expect(t[0]!.start).toBe(0);
    expect(t[0]!.end).toBeCloseTo(0.232, 3);
    // "dobry," starts at the 'd' (0.279) and ends with the comma
    expect(t[1]!.start).toBeCloseTo(0.279, 3);
    for (let i = 1; i < t.length; i++) expect(t[i]!.start).toBeGreaterThanOrEqual(t[i - 1]!.end - 1e-9);
    expect(t[t.length - 1]!.end).toBeLessThanOrEqual(2.0);
  });

  it('applies chunk offsets', () => {
    const t = timingsFromCharAlignment(script, input, fixture.alignment, { firstWord: 0, lastWord: 4 }, 10);
    expect(t[0]!.start).toBe(10);
  });

  it('still maps when the provider drops markup characters', () => {
    const s2 = buildSpeechScript('Dzień dobry, [pause:1s] mówi Vox Studio.', { language: 'pl' });
    const in2 = renderProviderInput(s2, 0, s2.spokenText.length, { renderPause });
    expect(in2.text).toContain('<break');
    // provider alignment only contains the spoken characters (markup removed)
    const t = timingsFromCharAlignment(s2, in2, fixture.alignment, { firstWord: 0, lastWord: 4 });
    expect(t.every((w) => Number.isFinite(w.start))).toBe(true);
    expect(t[2]!.text).toBe('mówi');
  });

  it('maps dictionary replacements back to the display word', () => {
    const s3 = buildSpeechScript('Dzień dobry, mówi VOX Studio.', {
      language: 'pl',
      dictionary: [{ term: 'VOX', replacement: 'Vox' }],
    });
    const in3 = renderProviderInput(s3, 0, s3.spokenText.length, { renderPause });
    const t = timingsFromCharAlignment(s3, in3, fixture.alignment, { firstWord: 0, lastWord: 4 });
    expect(t[3]!.text).toBe('VOX');
    expect(Number.isFinite(t[3]!.start)).toBe(true);
  });
});

describe('alignment – word level (forced alignment / STT)', () => {
  it('matches spoken words with small transcription differences and interpolates misses', () => {
    const script = buildSpeechScript('Witajcie w studiu, dzisiaj testujemy synchronizację napisów.', { language: 'pl' });
    const tokens = [
      { text: 'Witajcie', start: 0.0, end: 0.5 },
      { text: 'w', start: 0.5, end: 0.6 },
      { text: 'studiu', start: 0.6, end: 1.0 },
      { text: 'dzisiaj', start: 1.2, end: 1.6 },
      // "testujemy" missing from the transcript
      { text: 'synchronizacje', start: 2.3, end: 3.1 },
      { text: 'napisow', start: 3.1, end: 3.6 },
    ];
    const raw = timingsFromWordAlignment(script, tokens, { firstWord: 0, lastWord: script.words.length - 1 });
    expect(Number.isNaN(raw[4]!.start)).toBe(true);
    const t = finalizeTimings(raw, 3.8);
    expect(t[4]!.start).toBeGreaterThanOrEqual(1.6);
    expect(t[4]!.end).toBeLessThanOrEqual(2.3);
    expect(t[5]!.start).toBe(2.3);
    expect(t[6]!.end).toBe(3.6);
  });
});

describe('estimateTimings', () => {
  it('fills the duration and honours pauses', () => {
    const s = buildSpeechScript('Jeden dwa trzy. [pause:2s] Cztery pięć sześć.', { language: 'pl' });
    const t = finalizeTimings(estimateTimings(s, { firstWord: 0, lastWord: 5 }, 6), 6);
    expect(t).toHaveLength(6);
    expect(t[3]!.start - t[2]!.end).toBeGreaterThanOrEqual(2);
    expect(t[5]!.end).toBeLessThanOrEqual(6);
  });
});

describe('finalizeTimings', () => {
  it('enforces monotonic order and minimum duration', () => {
    const t = finalizeTimings(
      [
        { i: 0, text: 'a', start: 0.5, end: 0.4 },
        { i: 1, text: 'b', start: 0.3, end: 0.6 },
      ],
      2,
    );
    expect(t[0]!.end).toBeGreaterThan(t[0]!.start);
    expect(t[1]!.start).toBeGreaterThanOrEqual(t[0]!.end);
  });
});

describe('pagination', () => {
  const words = syntheticWords(
    'Dzisiaj pokażę wam jak stworzyć profesjonalny film z lektorem. Wszystko zajmie dosłownie dwie minuty, więc zaczynajmy od razu!'.split(' '),
  );

  it('respects line length and line count', () => {
    const pages = paginateCaptions(words, { maxCharsPerLine: 18, maxLines: 2, mode: 'phrase' });
    for (const p of pages) {
      expect(p.lines.length).toBeLessThanOrEqual(2);
      for (const l of p.lines) {
        const len = l.words.map((i) => words[i]!.text).join(' ').length;
        if (l.words.length > 1) expect(len).toBeLessThanOrEqual(18);
      }
    }
    // every word appears exactly once in order
    expect(pages.flatMap((p) => p.lines.flatMap((l) => l.words))).toEqual(words.map((_, i) => i));
  });

  it('breaks pages at sentence ends', () => {
    const pages = paginateCaptions(words, { maxCharsPerLine: 40, maxLines: 3, mode: 'phrase', maxPageDurationSec: 100 });
    const ends = pages.map((p) => {
      const last = p.lines[p.lines.length - 1]!.words;
      return words[last[last.length - 1]!]!.text;
    });
    expect(ends).toContain('lektorem.');
  });

  it('single-word mode shows one word per page', () => {
    const pages = paginateCaptions(words, { maxCharsPerLine: 20, maxLines: 1, mode: 'single-word' });
    expect(pages).toHaveLength(words.length);
  });

  it('pages are contiguous in time without overlap', () => {
    const pages = paginateCaptions(words, { maxCharsPerLine: 20, maxLines: 2, mode: 'phrase' });
    for (let i = 1; i < pages.length; i++) expect(pages[i]!.start).toBeGreaterThanOrEqual(pages[i - 1]!.end - 1e-9);
  });

  it('getCaptionFrame returns the word being spoken', () => {
    const pages = paginateCaptions(words, { maxCharsPerLine: 20, maxLines: 2, mode: 'phrase' });
    for (const [idx, w] of words.entries()) {
      const f = getCaptionFrame(pages, words, w.start + 0.01);
      expect(f.activeWord).toBe(idx);
      expect(f.page).not.toBeNull();
    }
    expect(getCaptionFrame(pages, words, 999).page).toBeNull();
  });
});

describe('styles', () => {
  it('ships at least 8 presets that validate', () => {
    expect(CAPTION_PRESETS.length).toBeGreaterThanOrEqual(8);
    for (const p of CAPTION_PRESETS) expect(() => resolveCaptionStyle(p.style)).not.toThrow();
    expect(CAPTION_PRESETS.filter((p) => p.tier === 'basic').length).toBeGreaterThanOrEqual(2);
  });

  it('applies user overrides and rejects invalid values', () => {
    const base = getCaptionPreset('dynamic-karaoke')!.style;
    const s = resolveCaptionStyle(base, { textColor: '#00FF00', positionY: 0.3 });
    expect(s.textColor).toBe('#00FF00');
    expect(() => resolveCaptionStyle(base, { textColor: 'green' as never })).toThrow();
  });

  it('scales layout with resolution', () => {
    const s = getCaptionPreset('bold-yellow')!.style;
    const a = computeCaptionLayout(s, 1080, 1920);
    const b = computeCaptionLayout(s, 720, 1280);
    expect(a.fontSizePx).toBe(78);
    expect(b.fontSizePx).toBe(52);
    expect(a.maxCharsPerLine).toBe(b.maxCharsPerLine);
    // landscape frames fit more characters per line
    expect(computeCaptionLayout(s, 1920, 1080).maxCharsPerLine).toBeGreaterThan(a.maxCharsPerLine);
  });
});

describe('ASS export', () => {
  const words = syntheticWords('Hello world, this is VOX STUDIO with *karaoke* captions.'.split(' '));
  const style = getCaptionPreset('dynamic-karaoke')!.style;
  const pages = buildCaptionPages(words, style, 1080, 1920);

  it('converts colors and times', () => {
    expect(assColor('#FF8800')).toBe('&H000088FF');
    expect(assColor('#000000', 0.5)).toBe('&H80000000');
    expect(assTime(3723.456)).toBe('1:02:03.46');
  });

  it('emits one main event per line per active-word interval with the active colour', () => {
    const ass = buildAss({ width: 1080, height: 1920, style, pages, words });
    expect(ass).toContain('PlayResX: 1080');
    expect(ass).toContain('PlayResY: 1920');
    const main = ass.split('\n').filter((l) => l.startsWith('Dialogue: 2,'));
    const expected = pages.reduce((s, p) => s + pageIntervals(p, words).length * p.lines.length, 0);
    expect(main).toHaveLength(expected);
    // active colour #B794FF → &HFF94B7&
    expect(ass).toContain('\\1c&HFF94B7&');
    // first word becomes active exactly at its timestamp
    expect(ass).toContain(`Dialogue: 2,${assTime(words[1]!.start)}`);
  });

  it('escapes override braces in user text', () => {
    const w = syntheticWords(['a{b}c', 'd\\e']);
    const ass = buildAss({ width: 1080, height: 1920, style, pages: buildCaptionPages(w, style, 1080, 1920), words: w });
    expect(ass).toContain('a｛b｝c');
    expect(ass).not.toContain('a{b}c');
  });

  it('box style adds a box layer and background style uses BorderStyle 3', () => {
    const viral = getCaptionPreset('social-viral')!.style;
    const ass = buildAss({ width: 1080, height: 1920, style: viral, pages: buildCaptionPages(words, viral, 1080, 1920), words });
    expect(ass).toMatch(/Dialogue: 1,.*,Box,/);
    const news = getCaptionPreset('news-reporter')!.style;
    const ass2 = buildAss({ width: 1920, height: 1080, style: news, pages: buildCaptionPages(words, news, 1920, 1080), words });
    expect(ass2).toMatch(/Style: Caption,Inter,\d+,[^,]+,[^,]+,&H38100B0B/);
    expect(ass2.split('\n').find((l) => l.startsWith('Style: Caption'))!.split(',')[15]).toBe('3');
  });

  it('highlight style colours keywords', () => {
    const hl = getCaptionPreset('highlight-words')!.style;
    const kw = pickKeywords(words);
    expect(kw.size).toBeGreaterThan(0);
    const ass = buildAss({ width: 1080, height: 1920, style: hl, pages: buildCaptionPages(words, hl, 1080, 1920), words, keywords: kw });
    expect(ass).toContain('\\1c&HFA8BA7&');
  });

  it('exports SRT and VTT', () => {
    const srt = buildSrt(pages, words);
    expect(srt.startsWith('1\n00:00:00,000 --> ')).toBe(true);
    const vtt = buildVtt(pages, words);
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('<00:00:00.350>');
  });
});

describe('word edits', () => {
  it('applies text fixes and keeps order', () => {
    const words = syntheticWords(['raz', 'dwa', 'trzy']);
    const edited = applyWordEdits(words, [{ i: 1, text: 'DWA' }, { i: 2, start: 0.1 }]);
    expect(edited[1]!.text).toBe('DWA');
    expect(edited[2]!.start).toBeGreaterThanOrEqual(edited[1]!.start);
  });
});
