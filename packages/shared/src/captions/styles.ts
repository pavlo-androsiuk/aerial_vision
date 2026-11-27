import { z } from 'zod';

/**
 * Caption style model. All pixel-like values are expressed for a 1080 px reference
 * short edge and scaled to the actual output, so the mobile preview and the FFmpeg render
 * produce the same layout.
 */

export const CAPTION_FONTS = ['Montserrat', 'Inter', 'Oswald', 'Playfair Display', 'Rubik'] as const;
export type CaptionFont = (typeof CAPTION_FONTS)[number];

export const CAPTION_ANIMATIONS = ['none', 'fade', 'pop', 'slide-up', 'bounce'] as const;
export const ACTIVE_WORD_EFFECTS = ['color', 'scale', 'box', 'underline'] as const;
export const DISPLAY_MODES = ['phrase', 'single-word', 'reveal'] as const;

const hex = z.string().regex(/^#([0-9a-fA-F]{6})$/, 'Expected #RRGGBB');

export const captionStyleSchema = z.object({
  fontFamily: z.enum(CAPTION_FONTS),
  fontWeight: z.union([z.literal(400), z.literal(500), z.literal(600), z.literal(700), z.literal(800), z.literal(900)]),
  /** Font size in px at 1080 px short edge. */
  fontSize: z.number().min(24).max(180),
  uppercase: z.boolean(),
  letterSpacing: z.number().min(-4).max(20),
  lineHeight: z.number().min(0.9).max(2),
  textColor: hex,
  /** Opacity of words that are not active (0..1). */
  inactiveOpacity: z.number().min(0).max(1),
  activeColor: hex,
  activeEffects: z.array(z.enum(ACTIVE_WORD_EFFECTS)),
  activeScale: z.number().min(1).max(1.6),
  activeBoxColor: hex,
  keywordColor: hex.nullable(),
  backgroundColor: hex.nullable(),
  backgroundOpacity: z.number().min(0).max(1),
  outlineColor: hex,
  outlineWidth: z.number().min(0).max(16),
  shadowColor: hex,
  shadowDepth: z.number().min(0).max(16),
  shadowBlur: z.number().min(0).max(20),
  shadowOpacity: z.number().min(0).max(1),
  /** Vertical centre of the caption block as a fraction of the frame height (0 = top, 1 = bottom). */
  positionY: z.number().min(0.05).max(0.95),
  align: z.enum(['center', 'left']),
  maxLines: z.number().int().min(1).max(3),
  /** Cap of characters per line; null = derive from the frame width. */
  maxCharsPerLine: z.number().int().min(4).max(60).nullable(),
  displayMode: z.enum(DISPLAY_MODES),
  animation: z.enum(CAPTION_ANIMATIONS),
});

export type CaptionStyle = z.infer<typeof captionStyleSchema>;
export const captionStyleOverridesSchema = captionStyleSchema.partial();
export type CaptionStyleOverrides = z.infer<typeof captionStyleOverridesSchema>;

export interface CaptionPreset {
  id: string;
  name: string;
  description: string;
  /** 'basic' presets are available on the FREE plan. */
  tier: 'basic' | 'pro';
  style: CaptionStyle;
}

const base: CaptionStyle = {
  fontFamily: 'Montserrat',
  fontWeight: 800,
  fontSize: 72,
  uppercase: false,
  letterSpacing: 0,
  lineHeight: 1.2,
  textColor: '#FFFFFF',
  inactiveOpacity: 1,
  activeColor: '#FFD400',
  activeEffects: ['color'],
  activeScale: 1,
  activeBoxColor: '#8B5CF6',
  keywordColor: null,
  backgroundColor: null,
  backgroundOpacity: 0,
  outlineColor: '#000000',
  outlineWidth: 4,
  shadowColor: '#000000',
  shadowDepth: 2,
  shadowBlur: 0,
  shadowOpacity: 0.6,
  positionY: 0.72,
  align: 'center',
  maxLines: 2,
  maxCharsPerLine: null,
  displayMode: 'phrase',
  animation: 'pop',
};

export const CAPTION_PRESETS: CaptionPreset[] = [
  {
    id: 'dynamic-karaoke',
    name: 'Dynamic Karaoke',
    description: 'Each spoken word lights up with a subtle pop.',
    tier: 'basic',
    style: { ...base, activeColor: '#B794FF', activeEffects: ['color', 'scale'], activeScale: 1.12, animation: 'pop' },
  },
  {
    id: 'news-reporter',
    name: 'News Reporter',
    description: 'Lower-third captions on a dark band, broadcast style.',
    tier: 'pro',
    style: {
      ...base,
      fontFamily: 'Inter',
      fontWeight: 600,
      fontSize: 54,
      textColor: '#F5F5F7',
      activeColor: '#7DD3FC',
      backgroundColor: '#0B0B10',
      backgroundOpacity: 0.78,
      outlineWidth: 0,
      shadowDepth: 0,
      shadowOpacity: 0,
      positionY: 0.86,
      animation: 'slide-up',
    },
  },
  {
    id: 'minimal-white',
    name: 'Minimal White',
    description: 'Clean white text with a soft shadow.',
    tier: 'basic',
    style: {
      ...base,
      fontFamily: 'Inter',
      fontWeight: 600,
      fontSize: 60,
      activeColor: '#FFFFFF',
      inactiveOpacity: 0.55,
      outlineWidth: 0,
      shadowDepth: 3,
      shadowBlur: 6,
      shadowOpacity: 0.65,
      animation: 'fade',
    },
  },
  {
    id: 'bold-yellow',
    name: 'Bold Yellow',
    description: 'Heavy uppercase type with punchy yellow highlights.',
    tier: 'pro',
    style: {
      ...base,
      fontWeight: 900,
      fontSize: 78,
      uppercase: true,
      activeColor: '#FFE600',
      activeEffects: ['color', 'scale'],
      activeScale: 1.08,
      outlineWidth: 7,
      shadowDepth: 4,
      shadowOpacity: 0.8,
      animation: 'pop',
    },
  },
  {
    id: 'social-viral',
    name: 'Social Media Viral',
    description: 'Huge 1–3 word captions with a coloured box on the active word.',
    tier: 'pro',
    style: {
      ...base,
      fontWeight: 900,
      fontSize: 104,
      uppercase: true,
      activeColor: '#FFFFFF',
      activeEffects: ['box', 'scale'],
      activeScale: 1.1,
      activeBoxColor: '#8B5CF6',
      outlineWidth: 6,
      shadowDepth: 4,
      shadowOpacity: 0.7,
      positionY: 0.6,
      maxLines: 1,
      maxCharsPerLine: 16,
      animation: 'bounce',
    },
  },
  {
    id: 'clean-modern',
    name: 'Clean Modern',
    description: 'Minimal sans-serif with an accent underline on the spoken word.',
    tier: 'basic',
    style: {
      ...base,
      fontFamily: 'Rubik',
      fontWeight: 500,
      fontSize: 58,
      activeColor: '#C4B5FD',
      activeEffects: ['color', 'underline'],
      outlineWidth: 0,
      shadowDepth: 2,
      shadowBlur: 4,
      shadowOpacity: 0.5,
      positionY: 0.8,
      animation: 'fade',
    },
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    description: 'Elegant serif subtitles with gentle fades, like a film.',
    tier: 'pro',
    style: {
      ...base,
      fontFamily: 'Playfair Display',
      fontWeight: 500,
      fontSize: 56,
      letterSpacing: 1.5,
      textColor: '#EDEDED',
      activeColor: '#FFFFFF',
      inactiveOpacity: 0.6,
      outlineWidth: 0,
      shadowDepth: 2,
      shadowBlur: 8,
      shadowOpacity: 0.75,
      positionY: 0.88,
      animation: 'fade',
    },
  },
  {
    id: 'highlight-words',
    name: 'Highlight Words',
    description: 'Key words stay coloured; the spoken word is underlined.',
    tier: 'pro',
    style: {
      ...base,
      fontWeight: 800,
      fontSize: 70,
      activeColor: '#FFFFFF',
      activeEffects: ['underline', 'scale'],
      activeScale: 1.06,
      keywordColor: '#A78BFA',
      outlineWidth: 5,
      animation: 'pop',
    },
  },
];

export function getCaptionPreset(id: string): CaptionPreset | undefined {
  return CAPTION_PRESETS.find((p) => p.id === id);
}

export function resolveCaptionStyle(base: CaptionStyle, overrides?: CaptionStyleOverrides | null): CaptionStyle {
  const merged = { ...base, ...(overrides ?? {}) };
  return captionStyleSchema.parse(merged);
}

export interface CaptionLayout {
  scale: number;
  fontSizePx: number;
  lineHeightPx: number;
  maxCharsPerLine: number;
  marginXPx: number;
  centerYPx: number;
  outlinePx: number;
  shadowPx: number;
  blurPx: number;
  letterSpacingPx: number;
  backgroundPaddingPx: number;
}

/**
 * Measured font metrics (fontTools, static TTFs from Google Fonts):
 *  - winRatio: (usWinAscent + usWinDescent) / unitsPerEm. libass maps the ASS "Fontsize" to this
 *    height, so ASS size = em size × winRatio. React Native uses the em size directly.
 *  - avgLower / avgUpper: average advance width (in em, spaces included) of typical PL/UA/EN text.
 */
export const FONT_METRICS: Record<CaptionFont, { winRatio: number; avgLower: number; avgUpper: number }> = {
  Montserrat: { winRatio: 1.562, avgLower: 0.535, avgUpper: 0.635 },
  Inter: { winRatio: 1.43, avgLower: 0.488, avgUpper: 0.596 },
  Oswald: { winRatio: 1.702, avgLower: 0.405, avgUpper: 0.465 },
  'Playfair Display': { winRatio: 1.41, avgLower: 0.468, avgUpper: 0.595 },
  Rubik: { winRatio: 1.532, avgLower: 0.5, avgUpper: 0.58 },
};

export function computeCaptionLayout(style: CaptionStyle, width: number, height: number): CaptionLayout {
  const scale = Math.min(width, height) / 1080;
  const fontSizePx = style.fontSize * scale;
  const marginXPx = Math.round(width * 0.07);
  const usable = width - marginXPx * 2;
  const m = FONT_METRICS[style.fontFamily];
  const weightFactor = style.fontWeight >= 800 ? 1.03 : style.fontWeight <= 500 ? 0.97 : 1;
  // 6% safety margin so measured text never touches the frame edge
  const charW = fontSizePx * (style.uppercase ? m.avgUpper : m.avgLower) * weightFactor * 1.06 + style.letterSpacing * scale;
  const fit = Math.max(4, Math.floor(usable / (charW * Math.max(1, style.activeScale))));
  const boxed = !!style.backgroundColor && style.backgroundOpacity > 0;
  const padding = Math.round(10 * scale);
  return {
    scale,
    fontSizePx: Math.round(fontSizePx),
    // Boxed styles stack line boxes edge to edge (libass box height = em × winRatio + 2 × padding).
    lineHeightPx: boxed
      ? Math.round(fontSizePx * m.winRatio + 2 * padding - 1)
      : Math.round(fontSizePx * style.lineHeight),
    maxCharsPerLine: style.maxCharsPerLine ? Math.min(style.maxCharsPerLine, fit) : fit,
    marginXPx,
    centerYPx: Math.round(height * style.positionY),
    outlinePx: Math.round(style.outlineWidth * scale * 10) / 10,
    shadowPx: Math.round(style.shadowDepth * scale * 10) / 10,
    blurPx: Math.round(style.shadowBlur * scale * 10) / 10,
    letterSpacingPx: Math.round(style.letterSpacing * scale * 10) / 10,
    backgroundPaddingPx: padding,
  };
}
