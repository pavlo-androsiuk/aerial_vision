import { z } from 'zod';
import { ASPECT_RATIOS, LANGUAGES, LOCALES, MAX_PREVIEW_LENGTH, MAX_TEXT_LENGTH, ROLES, PLAN_CODES, VOICE_TIERS } from '../constants';
import { captionStyleOverridesSchema } from '../captions/styles';

/**
 * Request/response contracts shared by the mobile app, the admin panel and the API.
 * The API validates every request body with these schemas.
 */

export const languageSchema = z.enum(LANGUAGES);
export const localeSchema = z.enum(LOCALES);
const hex = z.string().regex(/^#([0-9a-fA-F]{6})$/, 'Expected #RRGGBB');
const id = z.string().min(1).max(64);

// ---------------------------------------------------------------- auth
export const passwordSchema = z
  .string()
  .min(10, 'Password must have at least 10 characters')
  .max(128)
  .regex(/\p{L}/u, 'Password must contain a letter')
  .regex(/\d/u, 'Password must contain a digit');

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(60).optional(),
  appLanguage: languageSchema.optional(),
  acceptTerms: z.literal(true, { error: 'You must accept the Terms of Service' }),
  acceptPrivacy: z.literal(true, { error: 'You must accept the Privacy Policy' }),
  marketingConsent: z.boolean().optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });
export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(512) });
export const forgotPasswordSchema = z.object({ email: emailSchema });
/** 6-digit code sent in verification / password-reset e-mails. */
export const otpCodeSchema = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from the e-mail');

/** Either the link token, or the e-mail address + 6-digit code typed in the app. */
const linkOrCode = {
  token: z.string().min(20).max(256).optional(),
  email: emailSchema.optional(),
  code: otpCodeSchema.optional(),
};
const requireLinkOrCode = (v: { token?: string; email?: string; code?: string }) => !!v.token || (!!v.email && !!v.code);

export const verifyEmailSchema = z.object(linkOrCode).refine(requireLinkOrCode, { message: 'Enter the 6-digit code from the e-mail', path: ['code'] });
export const resetPasswordSchema = z
  .object({ ...linkOrCode, password: passwordSchema })
  .refine(requireLinkOrCode, { message: 'Enter the 6-digit code from the e-mail', path: ['code'] });
export const socialLoginSchema = z.object({
  idToken: z.string().min(20).max(8192),
  nonce: z.string().max(256).optional(),
  displayName: z.string().trim().max(60).optional(),
  acceptTerms: z.boolean().optional(),
});
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema });

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
}

// ---------------------------------------------------------------- profile
export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  username: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_.]+$/, 'Only letters, digits, "_" and "."')
    .optional(),
  appLanguage: languageSchema.optional(),
  marketingConsent: z.boolean().optional(),
});

export const registerDeviceSchema = z.object({
  pushToken: z.string().min(10).max(256),
  platform: z.enum(['ios', 'android', 'web']),
});

// ---------------------------------------------------------------- tts
export const voiceSettingsSchema = z.object({
  speed: z.number().min(0.5).max(2).default(1),
  /** Semitones; only applied when the provider supports pitch. */
  pitch: z.number().min(-12).max(12).default(0),
  /** 0 = expressive / variable, 1 = very stable (ElevenLabs stability). */
  stability: z.number().min(0).max(1).default(0.5),
  similarity: z.number().min(0).max(1).default(0.75),
  /** Expressiveness / style exaggeration (provider dependent). */
  style: z.number().min(0).max(1).default(0),
});
export type VoiceSettings = z.infer<typeof voiceSettingsSchema>;

export const pronunciationEntrySchema = z.object({
  term: z.string().trim().min(1).max(80),
  replacement: z.string().trim().min(1).max(160),
  caseSensitive: z.boolean().optional(),
});

export const createTtsJobSchema = z.object({
  text: z.string().min(1).max(MAX_TEXT_LENGTH),
  language: languageSchema,
  voiceId: id,
  settings: voiceSettingsSchema.default({ speed: 1, pitch: 0, stability: 0.5, similarity: 0.75, style: 0 }),
  dictionary: z.array(pronunciationEntrySchema).max(200).default([]),
  expandAbbreviations: z.boolean().default(true),
  projectId: id.optional(),
  /** Client generated key so retries after a lost connection do not create duplicate jobs. */
  idempotencyKey: z.string().min(8).max(80).optional(),
});
export type CreateTtsJobInput = z.infer<typeof createTtsJobSchema>;

export const previewTtsSchema = createTtsJobSchema
  .pick({ language: true, voiceId: true, settings: true, dictionary: true, expandAbbreviations: true })
  .extend({ text: z.string().min(1).max(MAX_PREVIEW_LENGTH) });

export const analyzeTextSchema = z.object({
  text: z.string().max(MAX_TEXT_LENGTH),
  language: languageSchema.optional(),
  voiceId: id.optional(),
  speed: z.number().min(0.5).max(2).optional(),
});

// ---------------------------------------------------------------- video composition
export const BACKGROUND_ANIMATIONS = ['none', 'zoom-in', 'zoom-out', 'pan-left', 'pan-right'] as const;
export const LOGO_POSITIONS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;

export const backgroundSchema = z.object({
  type: z.enum(['color', 'image', 'video', 'library']).default('color'),
  mediaId: id.nullable().default(null),
  libraryId: id.nullable().default(null),
  color: hex.default('#101014'),
  fit: z.enum(['cover', 'contain']).default('cover'),
  zoom: z.number().min(1).max(4).default(1),
  /** Pan of the zoomed background, -1..1 on each axis (0 = centred). */
  offsetX: z.number().min(-1).max(1).default(0),
  offsetY: z.number().min(-1).max(1).default(0),
  /** Optional crop rectangle of the source, normalised 0..1. */
  crop: z
    .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), width: z.number().min(0.05).max(1), height: z.number().min(0.05).max(1) })
    .nullable()
    .default(null),
  /** Video backgrounds: start offset in the source and looping. */
  trimStart: z.number().min(0).max(3600).default(0),
  loop: z.boolean().default(true),
  animation: z.enum(BACKGROUND_ANIMATIONS).default('none'),
  /** Darkening overlay that improves caption readability (0..0.8). */
  dim: z.number().min(0).max(0.8).default(0.15),
  blur: z.number().min(0).max(30).default(0),
});

export const voiceTrackSchema = z.object({
  ttsJobId: id.nullable().default(null),
  volume: z.number().min(0).max(2).default(1),
  delaySec: z.number().min(0).max(10).default(0),
});

export const musicTrackSchema = z.object({
  mediaId: id,
  volume: z.number().min(0).max(1).default(0.15),
  startAt: z.number().min(0).max(3600).default(0),
  fadeInSec: z.number().min(0).max(10).default(0.5),
  fadeOutSec: z.number().min(0).max(10).default(1.5),
  /** Lower music volume while the voice is speaking. */
  ducking: z.boolean().default(true),
});

export const logoSchema = z.object({
  mediaId: id,
  position: z.enum(LOGO_POSITIONS).default('top-right'),
  /** Logo width as a fraction of the frame width. */
  scale: z.number().min(0.05).max(0.5).default(0.18),
  opacity: z.number().min(0.1).max(1).default(0.9),
  showFrom: z.number().min(0).default(0),
  showUntil: z.number().min(0).nullable().default(null),
});

export const wordEditSchema = z.object({
  i: z.number().int().min(0),
  text: z.string().max(80).optional(),
  start: z.number().min(0).optional(),
  end: z.number().min(0).optional(),
});

export const captionsTrackSchema = z.object({
  enabled: z.boolean().default(true),
  presetId: z.string().min(1).max(64).default('dynamic-karaoke'),
  overrides: captionStyleOverridesSchema.default({}),
  edits: z.array(wordEditSchema).max(5000).default([]),
});

export const videoCompositionSchema = z.object({
  version: z.literal(1).default(1),
  aspectRatio: z.enum(ASPECT_RATIOS).default('9:16'),
  background: backgroundSchema.default(backgroundSchema.parse({})),
  voice: voiceTrackSchema.default(voiceTrackSchema.parse({})),
  captions: captionsTrackSchema.default(captionsTrackSchema.parse({})),
  music: musicTrackSchema.nullable().default(null),
  logo: logoSchema.nullable().default(null),
  intro: z.enum(['none', 'fade-in']).default('fade-in'),
  outro: z.enum(['none', 'fade-out']).default('fade-out'),
  /** Silence kept after the voice ends. */
  padEndSec: z.number().min(0).max(5).default(0.6),
});
export type VideoComposition = z.infer<typeof videoCompositionSchema>;

export function defaultComposition(): VideoComposition {
  return videoCompositionSchema.parse({});
}

// ---------------------------------------------------------------- projects
export const createProjectSchema = z.object({
  title: z.string().trim().min(1).max(120).default('Untitled project'),
  language: languageSchema.optional(),
  text: z.string().max(MAX_TEXT_LENGTH).optional(),
  voiceId: id.optional(),
});

export const updateProjectSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  text: z.string().max(MAX_TEXT_LENGTH).optional(),
  language: languageSchema.optional(),
  voiceId: id.nullable().optional(),
  settings: voiceSettingsSchema.partial().optional(),
  dictionary: z.array(pronunciationEntrySchema).max(200).optional(),
  composition: videoCompositionSchema.optional(),
  /** Optimistic concurrency – the version the client edited. */
  baseVersion: z.number().int().min(0).optional(),
});

// ---------------------------------------------------------------- renders
export const createRenderSchema = z.object({
  projectId: id,
  quality: z.enum(['720p', '1080p']).default('1080p'),
  fps: z.union([z.literal(30), z.literal(60)]).default(30),
  includeSubtitleFiles: z.boolean().default(false),
  idempotencyKey: z.string().min(8).max(80).optional(),
});

// ---------------------------------------------------------------- admin
export const adminUpdateUserSchema = z.object({
  role: z.enum(ROLES).optional(),
  blocked: z.boolean().optional(),
  blockReason: z.string().max(500).optional(),
  planCode: z.enum(PLAN_CODES).optional(),
  /** Per-user override of monthly credits (null removes the override). */
  creditLimitOverride: z.number().int().min(0).max(100_000_000).nullable().optional(),
  bonusCredits: z.number().int().min(-1_000_000).max(10_000_000).optional(),
});

export const adminVoiceSchema = z.object({
  name: z.string().trim().min(1).max(80),
  provider: z.enum(['elevenlabs', 'google', 'azure', 'openai']),
  providerVoiceId: z.string().trim().min(1).max(200),
  providerModel: z.string().trim().max(100).nullable().optional(),
  language: languageSchema,
  locale: localeSchema,
  gender: z.enum(['female', 'male']),
  profile: z.enum(['news', 'calm', 'commercial']),
  tier: z.enum(VOICE_TIERS),
  description: z.string().max(500).default(''),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  defaultSettings: voiceSettingsSchema.partial().default({}),
});

export const adminProviderUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  /** Price in USD per one million characters, per model id. */
  pricing: z.record(z.string(), z.object({ usdPerMillionChars: z.number().min(0), creditMultiplier: z.number().min(0.1).max(10) })).optional(),
  /** Provider ranking per language – lower is preferred. */
  priority: z.record(z.enum(LANGUAGES), z.number().int().min(0).max(100)).optional(),
  monthlyBudgetUsd: z.number().min(0).nullable().optional(),
});

export const adminPlanUpdateSchema = z.object({
  name: z.string().min(1).max(40).optional(),
  monthlyCredits: z.number().int().min(0).optional(),
  dailyGenerations: z.number().int().min(0).nullable().optional(),
  maxCharsPerGeneration: z.number().int().min(100).max(MAX_TEXT_LENGTH).optional(),
  maxProjects: z.number().int().min(0).nullable().optional(),
  voiceTiers: z.array(z.enum(VOICE_TIERS)).optional(),
  allCaptionStyles: z.boolean().optional(),
  watermark: z.boolean().optional(),
  maxExportShortEdge: z.union([z.literal(720), z.literal(1080)]).optional(),
  allow60fps: z.boolean().optional(),
  customBackgrounds: z.boolean().optional(),
  monthlyRenderSeconds: z.number().int().min(0).optional(),
  maxUploadMb: z.number().int().min(1).max(4096).optional(),
  priority: z.number().int().min(1).max(100).optional(),
  projectHistory: z.boolean().optional(),
  extraExports: z.boolean().optional(),
  retentionDays: z.number().int().min(1).max(3650).optional(),
  priceMonthlyUsd: z.number().min(0).optional(),
  revenueCatEntitlement: z.string().max(100).nullable().optional(),
});

export const adminEvaluationSchema = z.object({
  language: languageSchema,
  text: z.string().min(10).max(600),
  voiceIds: z.array(id).min(1).max(8),
});

export const adminRatingSchema = z.object({ score: z.number().int().min(1).max(5), notes: z.string().max(1000).optional() });

export const adminCaptionPresetSchema = z.object({
  name: z.string().min(1).max(60),
  description: z.string().max(200).default(''),
  tier: z.enum(['basic', 'pro']),
  enabled: z.boolean().default(true),
  style: captionStyleOverridesSchema,
});

export const adminBackgroundSchema = z.object({
  name: z.string().min(1).max(80),
  category: z.string().min(1).max(40),
  tier: z.enum(['basic', 'pro']).default('basic'),
  enabled: z.boolean().default(true),
});

/** Uniform error body returned by the API. */
export interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

/** Turn a ZodError into a flat `{ field: message }` object for forms. */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
