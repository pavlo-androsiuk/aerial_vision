import { ProviderInput, SpeechScript } from '../text/speech-script';
import { normalizeWord } from '../text/speech-script';

/**
 * Maps provider timestamps (character-level or word-level) onto the caption words of a
 * SpeechScript. All times are in seconds.
 */

export interface WordTiming {
  /** Display word index in the script. */
  i: number;
  text: string;
  start: number;
  end: number;
  emphasized?: boolean;
  sentenceEnd?: boolean;
}

export interface CharAlignment {
  characters: string[];
  starts: number[];
  ends: number[];
}

export interface TimedToken {
  text: string;
  start: number;
  end: number;
}

export interface WordRange {
  firstWord: number;
  lastWord: number;
}

const isSpace = (c: string | undefined) => c === undefined || /\s/u.test(c);

/**
 * Maps each alignment character to the spoken-text offset it represents.
 * Fast path: provider echoed our input verbatim. Slow path: sequential matching with
 * re-synchronisation (providers may drop markup or normalise whitespace).
 */
export function mapAlignmentToSpoken(input: ProviderInput, alignment: CharAlignment): Int32Array {
  const chars = alignment.characters;
  const out = new Int32Array(chars.length).fill(-1);
  if (chars.join('') === input.text) {
    out.set(input.map.subarray(0, chars.length));
    return out;
  }
  const src = input.text;
  let j = 0;
  const LOOKAHEAD = 48;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    if (isSpace(c)) {
      // whitespace never carries a word; just try to keep in sync
      while (j < src.length && /\s/u.test(src[j]!)) j++;
      continue;
    }
    let found = -1;
    for (let k = j; k < Math.min(src.length, j + LOOKAHEAD); k++) {
      if (src[k] === c || src[k]!.toLowerCase() === c.toLowerCase()) {
        found = k;
        break;
      }
    }
    if (found >= 0) {
      out[i] = input.map[found]!;
      j = found + 1;
    }
  }
  return out;
}

/** Times for every display word in `range`, from a character-level alignment. */
export function timingsFromCharAlignment(
  script: SpeechScript,
  input: ProviderInput,
  alignment: CharAlignment,
  range: WordRange,
  offsetSec = 0,
): WordTiming[] {
  const spokenIdx = mapAlignmentToSpoken(input, alignment);
  const startAt = new Map<number, number>();
  const endAt = new Map<number, number>();
  for (let i = 0; i < spokenIdx.length; i++) {
    const s = spokenIdx[i]!;
    if (s < 0 || isSpace(alignment.characters[i])) continue;
    const st = alignment.starts[i]!;
    const en = alignment.ends[i]!;
    if (!Number.isFinite(st) || !Number.isFinite(en)) continue;
    startAt.set(s, Math.min(startAt.get(s) ?? Infinity, st));
    endAt.set(s, Math.max(endAt.get(s) ?? -Infinity, en));
  }
  return collectWordTimes(script, range, offsetSec, (from, to) => {
    let start = Infinity;
    let end = -Infinity;
    for (let s = from; s < to; s++) {
      const a = startAt.get(s);
      const b = endAt.get(s);
      if (a !== undefined) start = Math.min(start, a);
      if (b !== undefined) end = Math.max(end, b);
    }
    return Number.isFinite(start) && Number.isFinite(end) ? { start, end } : null;
  });
}

/**
 * Times from a word-level alignment over the spoken text (forced alignment or STT output).
 * Spoken words are matched to the aligned tokens with a greedy look-ahead; unmatched words
 * are interpolated later by `finalizeTimings`.
 */
export function timingsFromWordAlignment(
  script: SpeechScript,
  tokens: TimedToken[],
  range: WordRange,
  offsetSec = 0,
): WordTiming[] {
  const startOffset = script.words[range.firstWord]!.spokenStart;
  const endOffset = script.words[range.lastWord]!.spokenEnd;
  const spoken: { norm: string; start: number; end: number }[] = [];
  const re = /\S+/gu;
  const text = script.spokenText.slice(startOffset, endOffset);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const norm = normalizeWord(m[0]);
    if (norm) spoken.push({ norm, start: startOffset + m.index, end: startOffset + m.index + m[0].length });
  }
  const tok = tokens.map((t) => ({ ...t, norm: normalizeWord(t.text) })).filter((t) => t.norm);
  const times: ({ start: number; end: number } | null)[] = new Array(spoken.length).fill(null);
  let j = 0;
  const LOOKAHEAD = 6;
  for (let i = 0; i < spoken.length && j < tok.length; i++) {
    let found = -1;
    for (let k = j; k < Math.min(tok.length, j + LOOKAHEAD); k++) {
      if (similar(spoken[i]!.norm, tok[k]!.norm)) {
        found = k;
        break;
      }
    }
    if (found >= 0) {
      times[i] = { start: tok[found]!.start, end: tok[found]!.end };
      j = found + 1;
    }
  }
  return collectWordTimes(script, range, offsetSec, (from, to) => {
    let start = Infinity;
    let end = -Infinity;
    spoken.forEach((w, idx) => {
      const t = times[idx];
      if (!t || w.end <= from || w.start >= to) return;
      start = Math.min(start, t.start);
      end = Math.max(end, t.end);
    });
    return Number.isFinite(start) ? { start, end } : null;
  });
}

function similar(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length > 3 && b.length > 3 && (a.startsWith(b) || b.startsWith(a))) return true;
  return levenshtein(a, b) <= Math.max(1, Math.floor(Math.min(a.length, b.length) / 4));
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length]!;
}

function collectWordTimes(
  script: SpeechScript,
  range: WordRange,
  offsetSec: number,
  timeOf: (from: number, to: number) => { start: number; end: number } | null,
): WordTiming[] {
  const out: WordTiming[] = [];
  for (let i = range.firstWord; i <= range.lastWord; i++) {
    const w = script.words[i]!;
    const t = timeOf(w.spokenStart, w.spokenEnd);
    out.push({
      i: w.index,
      text: w.text,
      start: t ? t.start + offsetSec : NaN,
      end: t ? t.end + offsetSec : NaN,
      emphasized: w.emphasized || undefined,
      sentenceEnd: w.sentenceEnd || undefined,
    });
  }
  splitGroups(script, out);
  return out;
}

/** Words sharing one spoken range (phrase replacements) split that time proportionally to their length. */
function splitGroups(script: SpeechScript, timings: WordTiming[]): void {
  let i = 0;
  while (i < timings.length) {
    const g = script.words[timings[i]!.i]!.group;
    let j = i;
    while (j + 1 < timings.length && script.words[timings[j + 1]!.i]!.group === g) j++;
    if (j > i && Number.isFinite(timings[i]!.start)) {
      const start = timings[i]!.start;
      const end = timings[i]!.end;
      const total = timings.slice(i, j + 1).reduce((s, t) => s + Math.max(1, t.text.length), 0);
      let cursor = start;
      for (let k = i; k <= j; k++) {
        const share = ((end - start) * Math.max(1, timings[k]!.text.length)) / total;
        timings[k]!.start = cursor;
        timings[k]!.end = cursor + share;
        cursor += share;
      }
    }
    i = j + 1;
  }
}

/**
 * Last-resort timing: distribute the audio duration over words proportionally to their
 * spoken length, honouring explicit pauses and sentence breaks. Callers MUST flag the
 * result as ESTIMATED so the UI can warn about limited sync accuracy.
 */
export function estimateTimings(script: SpeechScript, range: WordRange, durationSec: number, offsetSec = 0): WordTiming[] {
  const words = script.words.slice(range.firstWord, range.lastWord + 1);
  const SENTENCE_GAP = 2.5; // weight units (≈ chars)
  const weights = words.map((w, k) => {
    const len = w.spokenEnd > w.spokenStart ? w.spokenEnd - w.spokenStart : 0;
    const groupShare = words[k - 1]?.group === w.group ? 0 : len;
    return Math.max(1, groupShare || w.text.length) + 1;
  });
  const pauseTotal = words.reduce((s, w) => s + w.pauseBefore, 0);
  const gaps: number[] = words.map((w) => (w.sentenceEnd ? SENTENCE_GAP : 0));
  const unitTotal = weights.reduce((s, x) => s + x, 0) + gaps.reduce((s, x) => s + x, 0);
  const speechDuration = Math.max(0.1, durationSec - pauseTotal);
  const unit = speechDuration / Math.max(1, unitTotal);
  const out: WordTiming[] = [];
  let t = offsetSec;
  words.forEach((w, k) => {
    t += w.pauseBefore;
    const d = weights[k]! * unit;
    out.push({
      i: w.index,
      text: w.text,
      start: t,
      end: t + d * 0.92,
      emphasized: w.emphasized || undefined,
      sentenceEnd: w.sentenceEnd || undefined,
    });
    t += d + gaps[k]! * unit;
  });
  return out;
}

/**
 * Makes a timing list safe for playback: interpolates missing words, enforces monotonic
 * non-overlapping intervals and a minimum duration, and clamps to the audio length.
 */
export function finalizeTimings(timings: WordTiming[], totalDurationSec: number, minWordSec = 0.04): WordTiming[] {
  const out = timings.map((t) => ({ ...t }));
  const n = out.length;
  // interpolate gaps of unknown words between known neighbours
  let i = 0;
  while (i < n) {
    if (Number.isFinite(out[i]!.start)) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && !Number.isFinite(out[j]!.start)) j++;
    const from = i > 0 ? out[i - 1]!.end : 0;
    const to = j < n ? out[j]!.start : totalDurationSec;
    const span = Math.max(0, to - from);
    const totalLen = out.slice(i, j).reduce((s, w) => s + Math.max(1, w.text.length), 0);
    let cursor = from;
    for (let k = i; k < j; k++) {
      const d = (span * Math.max(1, out[k]!.text.length)) / Math.max(1, totalLen);
      out[k]!.start = cursor;
      out[k]!.end = cursor + d;
      cursor += d;
    }
    i = j;
  }
  for (let k = 0; k < n; k++) {
    const w = out[k]!;
    const prevEnd = k > 0 ? out[k - 1]!.end : 0;
    w.start = Math.max(w.start, prevEnd, 0);
    if (w.end < w.start + minWordSec) w.end = w.start + minWordSec;
    if (totalDurationSec > 0) {
      w.start = Math.min(w.start, Math.max(0, totalDurationSec - minWordSec));
      w.end = Math.min(w.end, totalDurationSec);
    }
    w.start = round3(w.start);
    w.end = round3(Math.max(w.end, w.start));
  }
  return out;
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** Mean absolute deviation (ms) between two timing lists – used to grade alignment quality in tests/evaluations. */
export function timingDeviationMs(a: WordTiming[], b: WordTiming[]): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.abs(a[i]!.start - b[i]!.start);
  return Math.round((sum / n) * 1000);
}
