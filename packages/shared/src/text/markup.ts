/**
 * Editor markup understood by VOX STUDIO AI.
 *
 *   [pause:1.5s]            – insert a pause (also: [pauza 1s], [пауза 500ms], [pause 2])
 *   *word*                  – emphasise a word (highlighted by the "Highlight Words" caption style)
 *   {NATO|na-to}            – display "NATO" in captions but pronounce it as "na-to"
 *
 * The parser produces a flat list of segments. Everything else is plain text.
 */

export type MarkupSegment =
  | { type: 'text'; text: string; emphasized: boolean; spoken?: string }
  | { type: 'pause'; seconds: number };

export const MAX_PAUSE_SECONDS = 5;

const TOKEN_RE =
  /\[(?:pause|pauza|пауза)[:\s]*(\d+(?:[.,]\d+)?)\s*(ms|s)?\s*\]|\{([^{}|]+)\|([^{}|]+)\}|\*([^*\n]+)\*/giu;

export function parseMarkup(input: string): MarkupSegment[] {
  const segments: MarkupSegment[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;
  const pushText = (text: string, emphasized = false, spoken?: string) => {
    if (!text) return;
    segments.push(spoken === undefined ? { type: 'text', text, emphasized } : { type: 'text', text, emphasized, spoken });
  };
  while ((m = TOKEN_RE.exec(input))) {
    pushText(input.slice(last, m.index));
    if (m[1] !== undefined) {
      const value = Number(m[1].replace(',', '.'));
      const seconds = m[2]?.toLowerCase() === 'ms' ? value / 1000 : value;
      segments.push({ type: 'pause', seconds: Math.min(MAX_PAUSE_SECONDS, Math.max(0.05, seconds)) });
    } else if (m[3] !== undefined && m[4] !== undefined) {
      pushText(m[3].trim(), false, m[4].trim());
    } else if (m[5] !== undefined) {
      pushText(m[5], true);
    }
    last = m.index + m[0].length;
  }
  pushText(input.slice(last));
  return segments;
}

/** Text without any markup (what a human would read). */
export function stripMarkup(input: string): string {
  return parseMarkup(input)
    .map((s) => (s.type === 'text' ? s.text : ' '))
    .join('')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function formatPause(seconds: number): string {
  const s = Math.round(seconds * 10) / 10;
  return `[pause:${s}s]`;
}
