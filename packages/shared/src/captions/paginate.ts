import { WordTiming } from './alignment';
import { CaptionStyle } from './styles';

/**
 * Groups timed words into caption "pages" (what is on screen at once) and lines.
 * The same pages drive the live preview on the phone and the FFmpeg/ASS render.
 */

export interface CaptionLine {
  /** Indices into the timings array. */
  words: number[];
}

export interface CaptionPage {
  index: number;
  start: number;
  end: number;
  lines: CaptionLine[];
}

export interface PaginateOptions {
  maxCharsPerLine: number;
  maxLines: number;
  mode: CaptionStyle['displayMode'];
  /** Upper bound of words per page (phrase mode). */
  maxWordsPerPage?: number;
  /** Force a new page when silence between words exceeds this. */
  breakOnPauseSec?: number;
  maxPageDurationSec?: number;
  /** How long a page lingers after its last word when there is silence afterwards. */
  lingerSec?: number;
  uppercase?: boolean;
}

const CLAUSE_END = /[,;:—–]$/u;

export function paginateCaptions(words: WordTiming[], opts: PaginateOptions): CaptionPage[] {
  const {
    maxCharsPerLine,
    maxLines,
    mode,
    maxWordsPerPage = mode === 'single-word' ? 1 : 12,
    breakOnPauseSec = 0.7,
    maxPageDurationSec = 4.5,
    lingerSec = 0.35,
  } = opts;
  const capacity = maxCharsPerLine * maxLines;
  const groups: number[][] = [];
  let cur: number[] = [];
  let curChars = 0;

  const flush = () => {
    if (cur.length) groups.push(cur);
    cur = [];
    curChars = 0;
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const len = w.text.length;
    if (cur.length) {
      const prev = words[cur[cur.length - 1]!]!;
      const first = words[cur[0]!]!;
      const gap = w.start - prev.end;
      const wouldChars = curChars + 1 + len;
      if (
        cur.length >= maxWordsPerPage ||
        wouldChars > capacity ||
        !fitsInLines(cur.map((k) => words[k]!.text).concat(w.text), maxCharsPerLine, maxLines) ||
        gap > breakOnPauseSec ||
        w.end - first.start > maxPageDurationSec ||
        prev.sentenceEnd ||
        (CLAUSE_END.test(prev.text) && curChars > capacity * 0.55)
      ) {
        flush();
      }
    }
    cur.push(i);
    curChars += (curChars ? 1 : 0) + len;
  }
  flush();

  const pages: CaptionPage[] = groups.map((g, index) => ({
    index,
    start: words[g[0]!]!.start,
    end: words[g[g.length - 1]!]!.end,
    lines: balanceLines(g, words, maxCharsPerLine, maxLines),
  }));

  // Extend each page until the next one starts (short gaps) or linger a bit (long gaps).
  for (let p = 0; p < pages.length; p++) {
    const page = pages[p]!;
    const next = pages[p + 1];
    if (next) {
      const gap = next.start - page.end;
      page.end = gap <= breakOnPauseSec ? next.start : page.end + Math.min(lingerSec, gap);
    } else {
      page.end = page.end + lingerSec;
    }
    page.start = Math.max(0, page.start);
  }
  return pages;
}

function fitsInLines(texts: string[], maxChars: number, maxLines: number): boolean {
  let lines = 1;
  let len = 0;
  for (const t of texts) {
    const add = len ? len + 1 + t.length : t.length;
    if (add > maxChars && len > 0) {
      lines++;
      len = t.length;
      if (lines > maxLines) return false;
    } else {
      len = add;
    }
  }
  return true;
}

/**
 * Splits a page into at most `maxLines` lines with the most even line lengths
 * (bottom-heavy pyramid when uneven, which reads better).
 */
export function balanceLines(indices: number[], words: WordTiming[], maxChars: number, maxLines: number): CaptionLine[] {
  const texts = indices.map((i) => words[i]!.text);
  const totalLen = texts.join(' ').length;
  if (maxLines <= 1 || totalLen <= maxChars || indices.length < 2) return [{ words: indices }];
  const lineCount = Math.min(maxLines, indices.length, Math.max(2, Math.ceil(totalLen / maxChars)));
  let best: number[][] | null = null;
  let bestScore = Infinity;
  const n = indices.length;
  const evaluate = (cuts: number[]) => {
    const parts: number[][] = [];
    let s = 0;
    for (const c of [...cuts, n]) {
      parts.push(indices.slice(s, c));
      s = c;
    }
    const lens = parts.map((p) => p.map((i) => words[i]!.text).join(' ').length);
    if (lens.some((l, k) => l > maxChars && parts[k]!.length > 1)) return;
    const max = Math.max(...lens);
    const min = Math.min(...lens);
    // prefer even lines; slightly prefer longer bottom lines
    const score = max - min + (lens[0]! > lens[lens.length - 1]! ? 0.5 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = parts;
    }
  };
  if (lineCount === 2) {
    for (let c = 1; c < n; c++) evaluate([c]);
  } else {
    for (let a = 1; a < n - 1; a++) for (let b = a + 1; b < n; b++) evaluate([a, b]);
  }
  if (!best) return [{ words: indices }];
  return (best as number[][]).map((w) => ({ words: w }));
}

export interface CaptionFrame {
  page: CaptionPage | null;
  /** Index (into timings) of the word being spoken, or -1 between words. */
  activeWord: number;
  /** 0..1 progress through the active word. */
  wordProgress: number;
  /** Seconds since the page appeared. */
  pageElapsed: number;
}

/** Binary search for the page visible at time t. */
export function findPageAt(pages: CaptionPage[], t: number): CaptionPage | null {
  let lo = 0;
  let hi = pages.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const p = pages[mid]!;
    if (t < p.start) hi = mid - 1;
    else if (t >= p.end) lo = mid + 1;
    else return p;
  }
  return null;
}

export function getCaptionFrame(pages: CaptionPage[], words: WordTiming[], t: number): CaptionFrame {
  const page = findPageAt(pages, t);
  if (!page) return { page: null, activeWord: -1, wordProgress: 0, pageElapsed: 0 };
  let activeWord = -1;
  let wordProgress = 0;
  const all = page.lines.flatMap((l) => l.words);
  for (let k = 0; k < all.length; k++) {
    const idx = all[k]!;
    const w = words[idx]!;
    const nextStart = k + 1 < all.length ? words[all[k + 1]!]!.start : page.end;
    // A word stays active until the next word begins (no flicker in tiny gaps).
    if (t >= w.start && t < Math.max(w.end, Math.min(nextStart, w.end + 0.25))) {
      activeWord = idx;
      wordProgress = Math.min(1, (t - w.start) / Math.max(0.001, w.end - w.start));
      break;
    }
  }
  return { page, activeWord, wordProgress, pageElapsed: t - page.start };
}

/** Whether a word should be visible in a page at time t, given the display mode. */
export function isWordVisible(mode: CaptionStyle['displayMode'], word: WordTiming, t: number): boolean {
  return mode !== 'reveal' || t >= word.start;
}

const STOP = new Set(
  (
    'a an the and or but of to in on at for with by from is are was were be been it this that these those as ' +
    'i w z na się nie że jest to do jak co oraz dla przez czy ale od po tak są być też już tylko ten ta te ' +
    'і й та що це не на як для з від до у в же ми ви вони він вона воно але або також вже тільки дуже'
  ).split(' '),
);

/**
 * Picks words to highlight in the "Highlight Words" style when the user did not mark any
 * with *asterisks*: numbers, capitalised words mid-sentence and long content words.
 * Returns indices into `words`.
 */
export function pickKeywords(words: WordTiming[], maxShare = 0.18): Set<number> {
  const marked = words.map((w, idx) => (w.emphasized ? idx : -1)).filter((idx) => idx >= 0);
  if (marked.length) return new Set(marked);
  const scored = words.map((w, idx) => {
    const core = w.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    const lower = core.toLowerCase();
    let score = 0;
    if (!core || STOP.has(lower)) return { idx, score: -1 };
    if (/\d/u.test(core)) score += 3;
    const prev = words[idx - 1];
    if (/^\p{Lu}/u.test(core) && prev && !prev.sentenceEnd) score += 2.5;
    score += Math.min(3, Math.max(0, core.length - 5) * 0.5);
    return { idx, score };
  });
  const limit = Math.max(1, Math.round(words.length * maxShare));
  const chosen = scored
    .filter((s) => s.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.idx);
  return new Set(chosen);
}
