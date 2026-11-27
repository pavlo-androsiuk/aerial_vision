/**
 * VOX STUDIO AI design system – dark studio look: black & graphite surfaces, silver text,
 * violet accents, rounded cards.
 */
export const colors = {
  bg: '#07070A',
  surface: '#111116',
  surface2: '#17171E',
  surface3: '#1F1F28',
  line: '#2A2A35',
  lineSoft: '#1E1E27',
  text: '#F2F2F5',
  muted: '#9C9CAB',
  faint: '#6B6B78',
  silver: '#C9C9D2',
  violet: '#8B5CF6',
  violetBright: '#A78BFA',
  violetSoft: 'rgba(139,92,246,0.16)',
  violetDeep: '#2A1A55',
  success: '#22C55E',
  warning: '#F59E0B',
  danger: '#EF4444',
  overlay: 'rgba(0,0,0,0.55)',
} as const;

export const gradients = {
  hero: ['#2A1A55', '#14101F', '#07070A'] as const,
  violet: ['#A78BFA', '#7C3AED'] as const,
  silver: ['#E4E4EA', '#9C9CAB'] as const,
  card: ['#1B1726', '#121218'] as const,
};

export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 } as const;
export const space = (n: number) => n * 4;

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  heavy: 'Inter_800ExtraBold',
} as const;

export const type = {
  display: { fontFamily: fonts.heavy, fontSize: 30, letterSpacing: -0.6, color: colors.text },
  title: { fontFamily: fonts.bold, fontSize: 22, letterSpacing: -0.3, color: colors.text },
  heading: { fontFamily: fonts.semibold, fontSize: 17, color: colors.text },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: colors.text },
  label: { fontFamily: fonts.medium, fontSize: 13, color: colors.muted },
  caption: { fontFamily: fonts.regular, fontSize: 12, color: colors.faint },
  overline: { fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 1.4, textTransform: 'uppercase' as const, color: colors.faint },
};

/** Loaded font face for a caption font family + weight (expo-google-fonts naming). */
export function captionFontFace(family: string, weight: number): string {
  const w = weight >= 900 ? 900 : weight >= 800 ? 800 : weight >= 700 ? 700 : weight >= 600 ? 600 : weight >= 500 ? 500 : 400;
  const names: Record<number, string> = { 400: '400Regular', 500: '500Medium', 600: '600SemiBold', 700: '700Bold', 800: '800ExtraBold', 900: '900Black' };
  const prefix: Record<string, string> = { Montserrat: 'Montserrat', Inter: 'Inter', Oswald: 'Oswald', 'Playfair Display': 'PlayfairDisplay', Rubik: 'Rubik' };
  const p = prefix[family] ?? 'Inter';
  // Oswald has 200–700 only; Playfair Display has 400–900; Rubik 300–900
  const clamped = p === 'Oswald' ? Math.min(w, 700) : w;
  return `${p}_${names[clamped]}`;
}
