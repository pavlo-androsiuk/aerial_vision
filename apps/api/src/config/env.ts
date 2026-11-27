import { z } from 'zod';

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));
const list = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []));
const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3000),
    PUBLIC_API_URL: z.string().url().default('http://localhost:3000'),
    PUBLIC_APP_URL: z.string().url().default('https://app.voxstudio.ai'),
    CORS_ORIGINS: list,
    PROCESS_ROLE: z.enum(['api', 'worker', 'all']).default('api'),

    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1).default('redis://localhost:6379'),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must have at least 32 characters'),
    ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().min(60).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).default(30),
    GOOGLE_CLIENT_IDS: list,
    APPLE_AUDIENCES: list,
    REQUIRE_EMAIL_VERIFICATION: bool(true),
    SEED_SUPER_ADMIN_EMAIL: optional,
    SEED_SUPER_ADMIN_PASSWORD: optional,

    MAIL_TRANSPORT: z.enum(['smtp', 'log']).default('log'),
    MAIL_FROM: z.string().default('VOX STUDIO AI <no-reply@voxstudio.ai>'),
    SMTP_HOST: optional,
    SMTP_PORT: z.coerce.number().int().default(587),
    SMTP_USER: optional,
    SMTP_PASSWORD: optional,
    SMTP_SECURE: bool(false),

    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('./storage-data'),
    STORAGE_SIGNING_SECRET: z.string().min(16).default('dev-only-storage-signing-secret'),
    S3_BUCKET: optional,
    S3_REGION: z.string().default('auto'),
    S3_ENDPOINT: optional,
    S3_ACCESS_KEY_ID: optional,
    S3_SECRET_ACCESS_KEY: optional,
    S3_FORCE_PATH_STYLE: bool(true),
    SIGNED_URL_TTL_SEC: z.coerce.number().int().min(60).default(3600),

    ELEVENLABS_API_KEY: optional,
    ELEVENLABS_BASE_URL: z.string().url().default('https://api.elevenlabs.io'),
    GOOGLE_TTS_API_KEY: optional,
    AZURE_SPEECH_KEY: optional,
    AZURE_SPEECH_REGION: z.string().default('westeurope'),
    OPENAI_API_KEY: optional,
    FORCED_ALIGNMENT_PROVIDER: z.enum(['elevenlabs', 'none']).default('elevenlabs'),

    FFMPEG_PATH: z.string().default('ffmpeg'),
    FFPROBE_PATH: z.string().default('ffprobe'),
    RENDER_TMP_DIR: z.string().default('./tmp'),
    RENDER_CONCURRENCY: z.coerce.number().int().min(1).default(1),
    TTS_CONCURRENCY: z.coerce.number().int().min(1).default(4),

    REVENUECAT_API_KEY: optional,
    REVENUECAT_WEBHOOK_AUTH: optional,

    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    SENTRY_DSN: optional,
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.MAIL_TRANSPORT !== 'smtp') ctx.addIssue({ code: 'custom', path: ['MAIL_TRANSPORT'], message: 'Production requires MAIL_TRANSPORT=smtp' });
      if (env.STORAGE_SIGNING_SECRET.startsWith('dev-only') || env.STORAGE_SIGNING_SECRET.startsWith('change-me'))
        ctx.addIssue({ code: 'custom', path: ['STORAGE_SIGNING_SECRET'], message: 'Set a real STORAGE_SIGNING_SECRET' });
      if (env.JWT_ACCESS_SECRET.startsWith('change-me')) ctx.addIssue({ code: 'custom', path: ['JWT_ACCESS_SECRET'], message: 'Set a real JWT_ACCESS_SECRET' });
      if (!env.PUBLIC_API_URL.startsWith('https://')) ctx.addIssue({ code: 'custom', path: ['PUBLIC_API_URL'], message: 'Production API must be served over HTTPS' });
    }
    if (env.STORAGE_DRIVER === 's3' && (!env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY))
      ctx.addIssue({ code: 'custom', path: ['S3_BUCKET'], message: 'S3 storage requires S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY' });
    if (env.MAIL_TRANSPORT === 'smtp' && !env.SMTP_HOST) ctx.addIssue({ code: 'custom', path: ['SMTP_HOST'], message: 'SMTP_HOST is required' });
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => ` - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${lines}`);
  }
  return parsed.data;
}
