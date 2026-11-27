import { WordTiming } from './alignment';
import { CaptionPage, paginateCaptions } from './paginate';
import { CaptionStyle, computeCaptionLayout } from './styles';

/** One call that turns word timings + a style into caption pages for a given frame size. */
export function buildCaptionPages(words: WordTiming[], style: CaptionStyle, width: number, height: number): CaptionPage[] {
  const layout = computeCaptionLayout(style, width, height);
  return paginateCaptions(words, {
    maxCharsPerLine: layout.maxCharsPerLine,
    maxLines: style.displayMode === 'single-word' ? 1 : style.maxLines,
    mode: style.displayMode,
    maxWordsPerPage: style.displayMode === 'single-word' ? 1 : style.maxLines === 1 ? 3 : 10,
    uppercase: style.uppercase,
  });
}

/** Apply caption edits made in the Subtitle Editor (text fixes and timing nudges). */
export interface WordEdit {
  i: number;
  text?: string;
  start?: number;
  end?: number;
}

export function applyWordEdits(words: WordTiming[], edits: WordEdit[] | undefined | null): WordTiming[] {
  if (!edits?.length) return words;
  const byIndex = new Map(edits.map((e) => [e.i, e]));
  const out = words.map((w) => {
    const e = byIndex.get(w.i);
    if (!e) return w;
    return {
      ...w,
      text: e.text !== undefined && e.text.trim() ? e.text.trim() : w.text,
      start: e.start ?? w.start,
      end: e.end ?? w.end,
    };
  });
  // keep monotonic order after manual nudges
  for (let k = 1; k < out.length; k++) {
    if (out[k]!.start < out[k - 1]!.start) out[k] = { ...out[k]!, start: out[k - 1]!.start };
    if (out[k]!.end < out[k]!.start) out[k] = { ...out[k]!, end: out[k]!.start + 0.04 };
  }
  return out;
}
