import { WordTiming } from './alignment';
import { CaptionPage, pickKeywords } from './paginate';
import { CaptionLayout, CaptionStyle, computeCaptionLayout, FONT_METRICS } from './styles';

/**
 * Builds an Advanced SubStation Alpha (.ass) script rendered by FFmpeg/libass.
 * Every page is emitted as a sequence of events – one per "active word" interval – so the
 * highlighted word changes exactly at the word timestamps returned by the TTS provider.
 */

export interface AssBuildOptions {
  width: number;
  height: number;
  style: CaptionStyle;
  pages: CaptionPage[];
  words: WordTiming[];
  /** Override automatic keyword detection (indices into `words`). */
  keywords?: Set<number>;
  title?: string;
}

/** '#RRGGBB' + opacity → ASS '&HAABBGGRR' (alpha 00 = opaque). */
export function assColor(hex: string, opacity = 1): string {
  const h = hex.replace('#', '');
  const r = h.slice(0, 2);
  const g = h.slice(2, 4);
  const b = h.slice(4, 6);
  return `&H${assAlpha(opacity)}${b}${g}${r}`.toUpperCase();
}

function assAlpha(opacity: number): string {
  const a = Math.round(255 * (1 - Math.max(0, Math.min(1, opacity))));
  return a.toString(16).padStart(2, '0').toUpperCase();
}

/** Seconds → H:MM:SS.cc */
export function assTime(t: number): string {
  const cs = Math.max(0, Math.round(t * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

export function escapeAssText(text: string): string {
  return text.replace(/\\/g, '＼').replace(/\{/g, '｛').replace(/\}/g, '｝').replace(/\n/g, ' ');
}

interface Interval {
  start: number;
  end: number;
  active: number;
  first: boolean;
  last: boolean;
}

/** Active-word intervals of a page; mirrors getCaptionFrame() so preview and export match. */
export function pageIntervals(page: CaptionPage, words: WordTiming[]): Interval[] {
  const all = page.lines.flatMap((l) => l.words);
  const raw: { start: number; end: number; active: number }[] = [];
  let cursor = page.start;
  all.forEach((idx, k) => {
    const w = words[idx]!;
    const nextStart = k + 1 < all.length ? words[all[k + 1]!]!.start : page.end;
    const activeEnd = Math.min(page.end, Math.max(w.end, Math.min(nextStart, w.end + 0.25)));
    const s = Math.max(w.start, cursor);
    if (s > cursor) raw.push({ start: cursor, end: s, active: -1 });
    if (activeEnd > s) raw.push({ start: s, end: activeEnd, active: idx });
    cursor = Math.max(cursor, activeEnd);
  });
  if (page.end > cursor) raw.push({ start: cursor, end: page.end, active: -1 });
  // Drop intervals shorter than one centisecond (would be invisible / rounding noise).
  const filtered = raw.filter((r) => Math.round(r.end * 100) > Math.round(r.start * 100));
  return filtered.map((r, k) => ({ ...r, first: k === 0, last: k === filtered.length - 1 }));
}

export function buildAss(opts: AssBuildOptions): string {
  const { width, height, style, pages, words } = opts;
  const L = computeCaptionLayout(style, width, height);
  const keywords = style.keywordColor ? opts.keywords ?? pickKeywords(words) : new Set<number>();
  const boxBackground = !!style.backgroundColor && style.backgroundOpacity > 0;
  const weightBold = style.fontWeight >= 600 ? -1 : 0;
  // libass sizes fonts by their Windows ascent+descent; convert our em size to that.
  const assFontSize = Math.round(L.fontSizePx * FONT_METRICS[style.fontFamily].winRatio);

  const header = [
    '[Script Info]',
    `Title: ${opts.title ?? 'VOX STUDIO AI captions'}`,
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    styleLine('Caption', {
      font: style.fontFamily,
      size: assFontSize,
      primary: assColor(style.textColor),
      outline: boxBackground ? assColor(style.backgroundColor!, style.backgroundOpacity) : assColor(style.outlineColor),
      back: assColor(style.shadowColor, style.shadowOpacity),
      bold: weightBold,
      spacing: L.letterSpacingPx,
      borderStyle: boxBackground ? 3 : 1,
      outlineW: boxBackground ? L.backgroundPaddingPx : L.outlinePx,
      shadow: style.shadowBlur > 0 ? 0 : L.shadowPx,
      marginH: L.marginXPx,
    }),
    styleLine('Box', {
      font: style.fontFamily,
      size: assFontSize,
      primary: assColor('#000000', 0),
      outline: assColor(style.activeBoxColor),
      back: assColor('#000000', 0),
      bold: weightBold,
      spacing: L.letterSpacingPx,
      borderStyle: 3,
      outlineW: Math.max(4, Math.round(L.fontSizePx * 0.14)),
      shadow: 0,
      marginH: L.marginXPx,
    }),
    styleLine('Shadow', {
      font: style.fontFamily,
      size: assFontSize,
      primary: assColor(style.shadowColor, style.shadowOpacity),
      outline: assColor(style.shadowColor, style.shadowOpacity),
      back: assColor('#000000', 0),
      bold: weightBold,
      spacing: L.letterSpacingPx,
      borderStyle: 1,
      outlineW: L.outlinePx,
      shadow: 0,
      marginH: L.marginXPx,
    }),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const events: string[] = [];
  const shadowLayer = style.shadowBlur > 0 && style.shadowOpacity > 0 && L.shadowPx > 0;
  const entranceScales = style.animation === 'pop' || style.animation === 'bounce';
  const scaleActive = style.activeEffects.includes('scale') && style.activeScale > 1;
  const colorActive = style.activeEffects.includes('color') || style.activeEffects.includes('box');
  const s100 = Math.round(style.activeScale * 100);

  for (const page of pages) {
    const lines = page.lines;
    const n = lines.length;
    const firstY = L.centerYPx - ((n - 1) * L.lineHeightPx) / 2;
    for (const iv of pageIntervals(page, words)) {
      const t0 = assTime(iv.start);
      const t1 = assTime(iv.end);
      // Active-word scaling is skipped while the page entrance animation scales the whole line.
      const scaleThisInterval = scaleActive && !(iv.first && entranceScales);
      lines.forEach((line, li) => {
        const y = Math.round(firstY + li * L.lineHeightPx);
        const x = style.align === 'left' ? L.marginXPx : Math.round(width / 2);
        const an = style.align === 'left' ? 4 : 5;
        const lineTags = (px: number, py: number, extra = '') =>
          `{\\an${an}${positionTags(style, iv, px, py, L)}\\b${style.fontWeight}${extra}${entranceTags(style, iv)}}`;

        const render = (wordTags: (idx: number, isActive: boolean, hidden: boolean) => string) =>
          line.words
            .map((idx, k) => {
              const w = words[idx]!;
              const isActive = idx === iv.active;
              const hidden = style.displayMode === 'reveal' && !isActive && w.start > iv.start + 0.001;
              let scale = '';
              if (isActive && scaleThisInterval) scale = `\\fscx100\\fscy100\\t(0,90,\\fscx${s100}\\fscy${s100})`;
              else if (scaleThisInterval && k > 0 && line.words[k - 1] === iv.active) scale = '\\fscx100\\fscy100';
              return `{${wordTags(idx, isActive, hidden)}${scale}}${escapeAssText(transform(w.text, style))}`;
            })
            // the separating space must not inherit the underline of the active word
            .join(style.activeEffects.includes('underline') ? '{\\u0} ' : ' ');

        if (shadowLayer) {
          const text = render((idx, isActive, hidden) => {
            const op = hidden ? 0 : style.shadowOpacity * (isActive ? 1 : style.inactiveOpacity);
            const a = assAlpha(op);
            return `\\1a&H${a}&\\3a&H${a}&`;
          });
          events.push(`Dialogue: 0,${t0},${t1},Shadow,,0,0,0,,${lineTags(x + L.shadowPx, y + L.shadowPx, `\\blur${L.blurPx}`)}${text}`);
        }

        if (style.activeEffects.includes('box') && iv.active >= 0 && line.words.includes(iv.active)) {
          const text = render((_idx, isActive) => (isActive ? '\\1a&HFF&\\3a&H00&' : '\\1a&HFF&\\3a&HFF&'));
          events.push(`Dialogue: 1,${t0},${t1},Box,,0,0,0,,${lineTags(x, y)}${text}`);
        }

        const text = render((idx, isActive, hidden) => {
          let color = style.textColor;
          if (isActive && colorActive) color = style.activeColor;
          else if (!isActive && keywords.has(idx) && style.keywordColor) color = style.keywordColor;
          const op = hidden ? 0 : isActive ? 1 : style.inactiveOpacity;
          const a = assAlpha(op);
          const shadowA = assAlpha(op * style.shadowOpacity);
          const outlineAlpha = boxBackground ? '' : `\\3a&H${a}&`;
          const underline = isActive && style.activeEffects.includes('underline') ? '\\u1' : '\\u0';
          return `\\1c${bgr(color)}\\1a&H${a}&${outlineAlpha}\\4a&H${shadowA}&${underline}`;
        });
        events.push(`Dialogue: 2,${t0},${t1},Caption,,0,0,0,,${lineTags(x, y)}${text}`);
      });
    }
  }
  return [...header, ...events, ''].join('\n');
}

function bgr(hex: string): string {
  const h = hex.replace('#', '');
  return `&H${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}&`.toUpperCase();
}

function transform(text: string, style: CaptionStyle): string {
  return style.uppercase ? text.toLocaleUpperCase() : text;
}

function positionTags(style: CaptionStyle, iv: Interval, x: number, y: number, L: CaptionLayout): string {
  if (iv.first && style.animation === 'slide-up') {
    const dy = Math.round(28 * L.scale);
    return `\\move(${x},${y + dy},${x},${y},0,160)`;
  }
  return `\\pos(${x},${y})`;
}

function entranceTags(style: CaptionStyle, iv: Interval): string {
  let tags = '';
  if (iv.first) {
    switch (style.animation) {
      case 'fade':
      case 'slide-up':
        tags += '\\fad(160,0)';
        break;
      case 'pop':
        tags += '\\fscx86\\fscy86\\t(0,110,\\fscx100\\fscy100)';
        break;
      case 'bounce':
        tags += '\\fscx70\\fscy70\\t(0,110,\\fscx110\\fscy110)\\t(110,190,\\fscx100\\fscy100)';
        break;
      default:
        break;
    }
  }
  if (iv.last && (style.animation === 'fade' || style.animation === 'slide-up')) tags += '\\fad(0,120)';
  return tags;
}

interface StyleLineInput {
  font: string;
  size: number;
  primary: string;
  outline: string;
  back: string;
  bold: number;
  spacing: number;
  borderStyle: 1 | 3;
  outlineW: number;
  shadow: number;
  marginH: number;
}

function styleLine(name: string, s: StyleLineInput): string {
  return `Style: ${name},${s.font},${s.size},${s.primary},${s.primary},${s.outline},${s.back},${s.bold},0,0,0,100,100,${s.spacing},0,${s.borderStyle},${s.outlineW},${s.shadow},5,${s.marginH},${s.marginH},0,1`;
}

// ---------------------------------------------------------------------------
// Plain subtitle exports (SRT / WebVTT) – phrase level, used by "extra export" options.
// ---------------------------------------------------------------------------

function pageText(page: CaptionPage, words: WordTiming[]): string {
  return page.lines.map((l) => l.words.map((i) => words[i]!.text).join(' ')).join('\n');
}

function srtTime(t: number, sep: ',' | '.'): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(r).padStart(3, '0')}`;
}

export function buildSrt(pages: CaptionPage[], words: WordTiming[]): string {
  return pages
    .map((p, i) => `${i + 1}\n${srtTime(p.start, ',')} --> ${srtTime(p.end, ',')}\n${pageText(p, words)}\n`)
    .join('\n');
}

export function buildVtt(pages: CaptionPage[], words: WordTiming[]): string {
  const cues = pages.map((p) => {
    // WebVTT supports karaoke-style inline timestamps.
    const body = p.lines
      .map((l) => l.words.map((i, k) => (k === 0 && l === p.lines[0] ? '' : `<${srtTime(words[i]!.start, '.')}>`) + words[i]!.text).join(' '))
      .join('\n');
    return `${srtTime(p.start, '.')} --> ${srtTime(p.end, '.')}\n${body}\n`;
  });
  return `WEBVTT\n\n${cues.join('\n')}`;
}
