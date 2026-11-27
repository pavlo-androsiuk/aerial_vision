import { LanguageCode } from '../constants';
import { abbreviationLookup } from './abbreviations';
import { parseMarkup } from './markup';

/**
 * A SpeechScript separates what is SHOWN (captions) from what is SPOKEN (sent to the TTS
 * provider). Pronunciation fixes ("WHO" → "dablju ejcz ou") and abbreviation expansion
 * ("np." → "na przykład") only change the spoken text; captions always show the user's
 * original words. Every display word knows the character range of its spoken form, which is
 * how provider timestamps are mapped back onto caption words.
 */

export interface PronunciationEntry {
  /** Word or phrase as written in the text. */
  term: string;
  /** How it should be pronounced (written phonetically in the target language). */
  replacement: string;
  caseSensitive?: boolean;
}

export interface DisplayWord {
  index: number;
  /** Caption text, including attached punctuation. */
  text: string;
  emphasized: boolean;
  /** [spokenStart, spokenEnd) range in SpeechScript.spokenText */
  spokenStart: number;
  spokenEnd: number;
  /** Words that share one spoken range (phrase replacements) share a group id. */
  group: number;
  sentenceEnd: boolean;
  /** Explicit pause (seconds) requested right before this word. */
  pauseBefore: number;
}

export interface ScriptPause {
  /** Offset in spokenText at which the pause is inserted. */
  at: number;
  seconds: number;
}

export interface SpeechScript {
  language: LanguageCode;
  spokenText: string;
  words: DisplayWord[];
  pauses: ScriptPause[];
  /** Characters billed by providers (spoken text without markup). */
  billableChars: number;
}

export interface BuildSpeechScriptOptions {
  language: LanguageCode;
  dictionary?: PronunciationEntry[];
  expandAbbreviations?: boolean;
}

interface Token {
  display: string;
  spoken: string;
  emphasized: boolean;
  group: number;
  pauseBefore: number;
  /** Locked tokens already have an explicit pronunciation and are not touched by later passes. */
  locked: boolean;
}

const LEADING_PUNCT = /^[("'„“«‘‚[]+/u;
const SENTENCE_END = /[.!?…]["'”»’)\]]*$/u;
const NUMBER_TOKEN = /^\d[\d\s.,]*$/u;

/** Lower-cased word without surrounding punctuation – used for matching. */
export function normalizeWord(word: string): string {
  return word
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/[^\p{L}\p{N}]+$/u, '')
    .replace(/[’ʼ]/g, "'");
}

function splitAffixes(token: string): { lead: string; core: string; trail: string } {
  const lead = token.match(LEADING_PUNCT)?.[0] ?? '';
  const rest = token.slice(lead.length);
  const trail = rest.match(/[,;:)"'”»’\]!?…]+$/u)?.[0] ?? '';
  return { lead, core: rest.slice(0, rest.length - trail.length), trail };
}

function isPunctuationOnly(token: string): boolean {
  return !/[\p{L}\p{N}]/u.test(token);
}

export function buildSpeechScript(input: string, options: BuildSpeechScriptOptions): SpeechScript {
  const { language, dictionary = [], expandAbbreviations = true } = options;
  const tokens: Token[] = [];
  let group = 0;
  let pendingPause = 0;

  for (const seg of parseMarkup(input)) {
    if (seg.type === 'pause') {
      pendingPause += seg.seconds;
      continue;
    }
    const parts = seg.text.split(/\s+/u).filter(Boolean);
    if (seg.spoken !== undefined) {
      // Explicit {display|spoken} override: all display words share the spoken range.
      const g = ++group;
      parts.forEach((p, i) => {
        tokens.push({
          display: p,
          spoken: i === 0 ? seg.spoken! : '',
          emphasized: seg.emphasized,
          group: g,
          pauseBefore: i === 0 ? pendingPause : 0,
          locked: true,
        });
        if (i === 0) pendingPause = 0;
      });
      continue;
    }
    for (const p of parts) {
      if (isPunctuationOnly(p) && tokens.length > 0 && pendingPause === 0) {
        // Stand-alone dashes/quotes stick to the previous word so they are never "spoken words".
        const prev = tokens[tokens.length - 1]!;
        prev.display += ` ${p}`;
        if (prev.spoken) prev.spoken += ` ${p}`;
        continue;
      }
      tokens.push({
        display: p,
        spoken: p,
        emphasized: seg.emphasized,
        group: ++group,
        pauseBefore: pendingPause,
        locked: false,
      });
      pendingPause = 0;
    }
  }

  applyDictionary(tokens, dictionary);
  if (expandAbbreviations) applyAbbreviations(tokens, language);

  // Assemble spoken text and offsets.
  const words: DisplayWord[] = [];
  const pauses: ScriptPause[] = [];
  let spokenText = '';
  const groupRanges = new Map<number, { start: number; end: number }>();
  tokens.forEach((t, i) => {
    let range = groupRanges.get(t.group);
    if (!range) {
      if (spokenText.length > 0) spokenText += ' ';
      // A pause is anchored at the first character of the word that follows it.
      if (t.pauseBefore > 0) pauses.push({ at: spokenText.length, seconds: t.pauseBefore });
      const start = spokenText.length;
      spokenText += t.spoken;
      range = { start, end: spokenText.length };
      groupRanges.set(t.group, range);
    }
    words.push({
      index: i,
      text: t.display,
      emphasized: t.emphasized,
      spokenStart: range.start,
      spokenEnd: range.end,
      group: t.group,
      sentenceEnd: isSentenceEnd(t.display, tokens[i + 1]?.display),
      pauseBefore: t.pauseBefore,
    });
  });
  if (pendingPause > 0) pauses.push({ at: spokenText.length, seconds: pendingPause });

  return { language, spokenText, words, pauses, billableChars: spokenText.length };
}

/**
 * "." only ends a sentence when the next word starts a new one (capital letter, digit or
 * quote) – so abbreviations like "np." or "e.g." in the middle of a sentence do not split
 * captions. "!", "?" and "…" always end a sentence.
 */
function isSentenceEnd(display: string, next: string | undefined): boolean {
  if (!SENTENCE_END.test(display)) return false;
  if (/[!?…]["'”»’)\]]*$/u.test(display) || next === undefined) return true;
  const core = next.replace(LEADING_PUNCT, '');
  return /^[\p{Lu}\p{N}]/u.test(core) || core.length === 0;
}

function applyDictionary(tokens: Token[], dictionary: PronunciationEntry[]): void {
  if (!dictionary.length) return;
  // Longer phrases first so "New York City" wins over "New York".
  const entries = dictionary
    .filter((e) => e.term.trim() && e.replacement.trim())
    .map((e) => ({ ...e, parts: e.term.trim().split(/\s+/u) }))
    .sort((a, b) => b.parts.length - a.parts.length);

  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i]!.locked) continue;
    for (const e of entries) {
      const n = e.parts.length;
      if (i + n > tokens.length) continue;
      let match = true;
      for (let k = 0; k < n; k++) {
        const tok = tokens[i + k]!;
        if (tok.locked) {
          match = false;
          break;
        }
        const a = e.caseSensitive ? stripEdges(tok.display) : normalizeWord(tok.display);
        const b = e.caseSensitive ? stripEdges(e.parts[k]!) : normalizeWord(e.parts[k]!);
        if (a !== b) {
          match = false;
          break;
        }
      }
      if (!match) continue;
      const first = tokens[i]!;
      const last = tokens[i + n - 1]!;
      const { lead } = splitAffixes(first.display);
      const { trail } = splitAffixes(last.display);
      const g = first.group;
      first.spoken = `${lead}${e.replacement.trim()}${trail}`;
      first.locked = true;
      for (let k = 1; k < n; k++) {
        const t = tokens[i + k]!;
        t.group = g;
        t.spoken = '';
        t.locked = true;
      }
      i += n - 1;
      break;
    }
  }
}

function stripEdges(word: string): string {
  return word.replace(/^[^\p{L}\p{N}]+/u, '').replace(/[^\p{L}\p{N}]+$/u, '');
}

function applyAbbreviations(tokens: Token[], language: LanguageCode): void {
  const lookup = abbreviationLookup(language);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.locked) continue;
    const { lead, core, trail } = splitAffixes(t.display);
    const rule = lookup.get(core.toLowerCase());
    if (!rule) continue;
    const prev = tokens[i - 1];
    if (rule.afterNumber && !(prev && NUMBER_TOKEN.test(stripEdges(prev.display)))) continue;
    const next = tokens[i + 1];
    const endsSentence =
      !rule.title && core.endsWith('.') && (!next || /^\p{Lu}/u.test(splitAffixes(next.display).core));
    const expansion = /^\p{Lu}/u.test(core) ? capitalize(rule.expansion) : rule.expansion;
    t.spoken = `${lead}${expansion}${endsSentence ? '.' : ''}${trail}`;
    t.locked = true;
  }
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------------------------------------------------------------------------
// Provider input rendering & chunking
// ---------------------------------------------------------------------------

export interface ProviderInput {
  /** Exact string sent to the provider. */
  text: string;
  /** For each char of `text`: the spokenText offset it represents, or -1 for markup (pause tags, escapes). */
  map: Int32Array;
}

export interface RenderInputOptions {
  /** Converts a pause to provider syntax, e.g. `<break time="1.5s" />`. Return '' if unsupported. */
  renderPause: (seconds: number) => string;
  /** Escape one spoken character (e.g. XML escaping for SSML). */
  escapeChar?: (ch: string) => string;
  prefix?: string;
  suffix?: string;
}

export function renderProviderInput(
  script: SpeechScript,
  start: number,
  end: number,
  opts: RenderInputOptions,
): ProviderInput {
  const out: string[] = [];
  const map: number[] = [];
  const pushMarkup = (s: string) => {
    for (const ch of s) {
      out.push(ch);
      map.push(-1);
    }
  };
  const pausesByOffset = new Map<number, number>();
  for (const p of script.pauses) {
    if (p.at >= start && p.at <= end) pausesByOffset.set(p.at, (pausesByOffset.get(p.at) ?? 0) + p.seconds);
  }
  if (opts.prefix) pushMarkup(opts.prefix);
  const pauseAt = (offset: number) => {
    const s = pausesByOffset.get(offset);
    if (s) {
      const tag = opts.renderPause(s);
      if (tag) pushMarkup(` ${tag} `);
    }
  };
  for (let i = start; i < end; i++) {
    pauseAt(i);
    const ch = script.spokenText[i]!;
    const escaped = opts.escapeChar ? opts.escapeChar(ch) : ch;
    for (const c of escaped) {
      out.push(c);
      map.push(i);
    }
  }
  if (end === script.spokenText.length) pauseAt(end);
  if (opts.suffix) pushMarkup(opts.suffix);
  return { text: out.join(''), map: Int32Array.from(map) };
}

export const xmlEscapeChar = (ch: string): string =>
  ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : ch === "'" ? '&apos;' : ch;

export interface ScriptChunk {
  index: number;
  /** spokenText range */
  start: number;
  end: number;
  /** display word index range [firstWord, lastWord] */
  firstWord: number;
  lastWord: number;
}

/**
 * Splits a script into provider-sized chunks, preferring sentence boundaries, then
 * clause boundaries (, ; :), then word boundaries. Chunks never split a word group.
 */
export function chunkScript(script: SpeechScript, maxChars: number): ScriptChunk[] {
  const { words } = script;
  if (!words.length) return [];
  const chunks: ScriptChunk[] = [];
  let first = 0;
  while (first < words.length) {
    const startOffset = words[first]!.spokenStart;
    let lastFit = first;
    let lastSentence = -1;
    let lastClause = -1;
    for (let i = first; i < words.length; i++) {
      const w = words[i]!;
      // Do not split inside a group.
      const nextSameGroup = words[i + 1]?.group === w.group;
      if (w.spokenEnd - startOffset > maxChars && i > first) break;
      lastFit = i;
      if (nextSameGroup) continue;
      if (w.sentenceEnd) lastSentence = i;
      else if (/[,;:—–]$/u.test(w.text)) lastClause = i;
      if (w.spokenEnd - startOffset > maxChars) break;
    }
    let last: number;
    if (lastFit === words.length - 1) last = lastFit;
    else if (lastSentence >= first && words[lastSentence]!.spokenEnd - startOffset > maxChars * 0.4) last = lastSentence;
    else if (lastClause >= first && words[lastClause]!.spokenEnd - startOffset > maxChars * 0.4) last = lastClause;
    else if (lastSentence >= first) last = lastSentence;
    else last = lastFit;
    // extend to the end of a group
    while (words[last + 1] && words[last + 1]!.group === words[last]!.group) last++;
    chunks.push({
      index: chunks.length,
      start: startOffset,
      end: words[last]!.spokenEnd,
      firstWord: first,
      lastWord: last,
    });
    first = last + 1;
  }
  return chunks;
}
