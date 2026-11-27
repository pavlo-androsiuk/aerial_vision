import { LanguageCode } from '../constants';

/**
 * Lightweight, dependency-free language identification for the three supported
 * languages (Polish, Ukrainian, English). It also recognises Russian so we can
 * warn the user instead of silently reading Russian text with a Ukrainian voice.
 *
 * Signals: script (Latin / Cyrillic), language-specific letters and stop-words.
 */

export type DetectedLanguage = LanguageCode | 'ru' | 'unknown';

export interface LanguageDetection {
  language: DetectedLanguage;
  /** 0..1 */
  confidence: number;
  script: 'latin' | 'cyrillic' | 'mixed' | 'none';
  scores: Record<'pl' | 'uk' | 'en' | 'ru', number>;
}

const PL_LETTERS = /[ąćęłńóśźż]/giu;
const UK_LETTERS = /[іїєґ]/giu;
const RU_LETTERS = /[ыэъё]/giu;
const CYRILLIC = /\p{Script=Cyrillic}/gu;
const LATIN = /\p{Script=Latin}/gu;

const STOPWORDS: Record<'pl' | 'uk' | 'en' | 'ru', Set<string>> = {
  pl: new Set(
    'i w z na się nie że jest to do jak co oraz dla przez czy ale od po tak są być też już tylko ten ta te tego jego jej który która które może bardzo jestem jesteś mamy ma można przy we ze o u a my wy oni będzie było była'.split(
      ' ',
    ),
  ),
  en: new Set(
    'the and of to in is that it for on with as are this was be by at you we they from have has had not but or an will can would there their which what when your our all more about one'.split(
      ' ',
    ),
  ),
  uk: new Set(
    'і й та що це не на як для з від до у в же ми ви вони він вона воно який яка які але або також вже тільки дуже бути буде було була є має можна при про після через якщо щоб його її їх ще так'.split(
      ' ',
    ),
  ),
  ru: new Set(
    'и что это не на как для с от до в же мы вы они он она оно который которая которые но или также уже только очень быть будет было была есть может можно при про после через если чтобы его её их ещё так'.split(
      ' ',
    ),
  ),
};

function count(text: string, re: RegExp): number {
  const m = text.match(re);
  return m ? m.length : 0;
}

export function tokenizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}'’ʼ-]+/u)
    .filter(Boolean);
}

export function detectLanguage(text: string): LanguageDetection {
  const scores = { pl: 0, uk: 0, en: 0, ru: 0 };
  const cyr = count(text, CYRILLIC);
  const lat = count(text, LATIN);
  const letters = cyr + lat;
  if (letters === 0) {
    return { language: 'unknown', confidence: 0, script: 'none', scores };
  }
  const script: LanguageDetection['script'] =
    cyr / letters > 0.85 ? 'cyrillic' : lat / letters > 0.85 ? 'latin' : 'mixed';

  const words = tokenizeWords(text);
  for (const w of words) {
    for (const lang of ['pl', 'en', 'uk', 'ru'] as const) {
      if (STOPWORDS[lang].has(w)) scores[lang] += 1;
    }
  }
  // Distinctive letters are strong evidence.
  scores.pl += count(text, PL_LETTERS) * 1.5;
  scores.uk += count(text, UK_LETTERS) * 2;
  scores.ru += count(text, RU_LETTERS) * 2;
  // Apostrophe inside a Cyrillic word (п'ять, м'який) is typical for Ukrainian.
  scores.uk += count(text, /\p{Script=Cyrillic}['’ʼ]\p{Script=Cyrillic}/gu) * 2;

  // Script prior: Cyrillic letters can only be uk/ru, Latin only pl/en.
  const cyrShare = cyr / letters;
  const latShare = lat / letters;
  scores.uk += 0.5 * cyrShare * Math.min(words.length, 4);
  scores.ru += 0.25 * cyrShare * Math.min(words.length, 4);
  scores.en += 0.5 * latShare * Math.min(words.length, 4);
  scores.pl += 0.35 * latShare * Math.min(words.length, 4);
  if (cyr === 0) {
    scores.uk = 0;
    scores.ru = 0;
  }
  if (lat === 0) {
    scores.pl = 0;
    scores.en = 0;
  }

  const ranked = (Object.entries(scores) as [keyof typeof scores, number][]).sort((a, b) => b[1] - a[1]);
  const [best, second] = ranked;
  const total = ranked.reduce((s, [, v]) => s + v, 0);
  if (!best || best[1] <= 0) {
    return { language: 'unknown', confidence: 0, script, scores };
  }
  const margin = (best[1] - (second?.[1] ?? 0)) / Math.max(best[1], 1);
  const share = best[1] / Math.max(total, 1e-9);
  const confidence = Math.max(0, Math.min(1, 0.5 * share + 0.5 * margin));
  return { language: best[0], confidence: Number(confidence.toFixed(3)), script, scores };
}

/** Split text into sentences (keeps the punctuation). */
export function splitSentences(text: string): { text: string; start: number; end: number }[] {
  const out: { text: string; start: number; end: number }[] = [];
  const re = /[^.!?…\n]+(?:[.!?…]+|\n|$)/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[0];
    if (!raw.trim()) {
      if (m.index === re.lastIndex) re.lastIndex++;
      continue;
    }
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    out.push({ text: trimmed, start: m.index + lead, end: m.index + lead + trimmed.length });
    if (m.index === re.lastIndex) re.lastIndex++;
  }
  return out;
}

export interface MixedLanguageSegment {
  text: string;
  start: number;
  end: number;
  language: DetectedLanguage;
  confidence: number;
}

/**
 * Finds sentences whose language differs from the expected one. Short sentences
 * (< 3 words) are ignored because single brand names/terms are normal in any text.
 */
export function findMixedLanguageSegments(text: string, expected: LanguageCode): MixedLanguageSegment[] {
  const res: MixedLanguageSegment[] = [];
  for (const s of splitSentences(text)) {
    if (tokenizeWords(s.text).length < 3) continue;
    const d = detectLanguage(s.text);
    if (d.language !== 'unknown' && d.language !== expected && d.confidence >= 0.45) {
      res.push({ ...s, language: d.language, confidence: d.confidence });
    }
  }
  return res;
}
