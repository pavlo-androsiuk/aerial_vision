/**
 * Core domain constants shared by the API, the mobile app and the admin panel.
 */

export const LANGUAGES = ['pl', 'uk', 'en'] as const;
export type LanguageCode = (typeof LANGUAGES)[number];

/** Locales offered to the user. English has two accents (US / GB). */
export const LOCALES = ['pl-PL', 'uk-UA', 'en-US', 'en-GB'] as const;
export type LocaleCode = (typeof LOCALES)[number];

export const LANGUAGE_META: Record<
  LanguageCode,
  { code: LanguageCode; label: string; nativeLabel: string; flag: string; defaultLocale: LocaleCode; locales: LocaleCode[] }
> = {
  pl: { code: 'pl', label: 'Polish', nativeLabel: 'Polski', flag: '🇵🇱', defaultLocale: 'pl-PL', locales: ['pl-PL'] },
  uk: { code: 'uk', label: 'Ukrainian', nativeLabel: 'Українська', flag: '🇺🇦', defaultLocale: 'uk-UA', locales: ['uk-UA'] },
  en: { code: 'en', label: 'English', nativeLabel: 'English', flag: '🇬🇧', defaultLocale: 'en-US', locales: ['en-US', 'en-GB'] },
};

export function localeToLanguage(locale: LocaleCode): LanguageCode {
  return locale.slice(0, 2) as LanguageCode;
}

export const GENDERS = ['female', 'male'] as const;
export type VoiceGender = (typeof GENDERS)[number];

/** The three voice profiles the product offers per language and gender. */
export const VOICE_PROFILES = ['news', 'calm', 'commercial'] as const;
export type VoiceProfile = (typeof VOICE_PROFILES)[number];

export const VOICE_PROFILE_LABELS: Record<VoiceProfile, { pl: string; uk: string; en: string }> = {
  news: { pl: 'Dziennikarski', uk: 'Дикторський', en: 'News anchor' },
  calm: { pl: 'Naturalny, spokojny', uk: 'Природний, спокійний', en: 'Natural & calm' },
  commercial: { pl: 'Dynamiczny reklamowy', uk: 'Динамічний рекламний', en: 'Dynamic commercial' },
};

export const VOICE_TIERS = ['basic', 'standard', 'premium'] as const;
export type VoiceTier = (typeof VOICE_TIERS)[number];

export const ROLES = ['USER', 'ADMIN', 'SUPER_ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const PLAN_CODES = ['FREE', 'PRO', 'BUSINESS'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const ASPECT_RATIOS = ['9:16', '16:9', '1:1', '4:5'] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];

/** Output frame size for each aspect ratio at the 1080p tier (short edge = 1080). */
export const ASPECT_RATIO_DIMENSIONS: Record<AspectRatio, { width: number; height: number; label: string }> = {
  '9:16': { width: 1080, height: 1920, label: 'TikTok · Reels · Shorts' },
  '16:9': { width: 1920, height: 1080, label: 'YouTube' },
  '1:1': { width: 1080, height: 1080, label: 'Instagram' },
  '4:5': { width: 1080, height: 1350, label: 'Instagram Feed' },
};

/** Scale an output frame so its short edge equals `shortEdge` (720 or 1080). Always even numbers (H.264). */
export function dimensionsFor(aspect: AspectRatio, shortEdge: 720 | 1080): { width: number; height: number } {
  const base = ASPECT_RATIO_DIMENSIONS[aspect];
  const factor = shortEdge / Math.min(base.width, base.height);
  const even = (n: number) => Math.round((n * factor) / 2) * 2;
  return { width: even(base.width), height: even(base.height) };
}

export const JOB_STATUSES = ['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELED'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** How word timestamps were obtained. Shown to users so they know how precise the sync is. */
export const ALIGNMENT_SOURCES = ['PROVIDER', 'FORCED_ALIGNMENT', 'ESTIMATED'] as const;
export type AlignmentSource = (typeof ALIGNMENT_SOURCES)[number];

export const PROVIDER_IDS = ['elevenlabs', 'google', 'azure', 'openai'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

/** Average speaking speed at speed=1.0, in characters per second (used for estimates only). */
export const CHARS_PER_SECOND: Record<LanguageCode, number> = {
  pl: 14.5,
  uk: 14,
  en: 15.5,
};

export const MAX_TEXT_LENGTH = 50_000;
export const MAX_PREVIEW_LENGTH = 300;
