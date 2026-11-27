import type { CaptionStyle, PlanLimits, ProviderCapabilities, VideoComposition, VoiceSettings, WordTiming } from '@vox/shared';

export interface Me {
  id: string;
  email: string;
  emailVerified: boolean;
  displayName: string | null;
  username: string | null;
  avatarUrl: string | null;
  appLanguage: 'pl' | 'uk' | 'en';
  role: 'USER' | 'ADMIN' | 'SUPER_ADMIN';
  planCode: 'FREE' | 'PRO' | 'BUSINESS';
  marketingConsent: boolean;
  hasPassword: boolean;
  signInMethods: string[];
  createdAt: string;
  subscription: { planCode: string; status: string; store: string; productId: string | null; currentPeriodEnd: string | null; willRenew: boolean } | null;
  usage: {
    plan: PlanLimits;
    creditLimit: number;
    creditsUsed: number;
    creditsReserved: number;
    creditsRemaining: number;
    generationsToday: number;
    generationsThisPeriod: number;
    renderSecondsUsed: number;
    renderSecondsLimit: number;
    periodEnd: string;
  };
}

export interface Voice {
  id: string;
  name: string;
  language: string;
  locale: string;
  gender: 'female' | 'male';
  profile: 'news' | 'calm' | 'commercial';
  profileLabel: { pl: string; uk: string; en: string };
  tier: 'basic' | 'standard' | 'premium';
  description: string;
  provider: string;
  providerName: string;
  capabilities: ProviderCapabilities;
  defaultSettings: VoiceSettings;
  locked: boolean;
  available: boolean;
  hasSample: boolean;
  qualityScore: number | null;
}

export interface TtsJob {
  id: string;
  status: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELED';
  progress: number;
  projectId: string | null;
  language: string;
  voiceId: string;
  provider: string;
  textPreview: string;
  billableChars: number;
  credits: number;
  durationSec: number | null;
  audioUrl: string | null;
  words?: WordTiming[];
  alignmentSource: string | null;
  syncAccuracy: 'exact' | 'aligned' | 'estimated' | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
  expired: boolean;
}

export interface TextAnalysisResult {
  billableChars: number;
  wordCount: number;
  estimatedDurationSec: number;
  credits: number;
  creditsRemaining: number;
  maxCharsPerGeneration: number;
  exceedsCredits: boolean;
  suggestedLanguage: 'pl' | 'uk' | 'en' | null;
  detection: { language: string; confidence: number };
  warnings: { code: string; message: string; details?: Record<string, unknown> }[];
}

export interface Project {
  id: string;
  title: string;
  language: string;
  text: string;
  voiceId: string | null;
  settings: VoiceSettings;
  dictionary: { term: string; replacement: string }[];
  composition: VideoComposition;
  version: number;
  lastTtsJobId: string | null;
  thumbnailUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Media {
  id: string;
  kind: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'LOGO';
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  fps: number | null;
  originalName: string | null;
  url: string;
  thumbnailUrl: string | null;
}

export interface LibraryBackground {
  id: string;
  name: string;
  category: string;
  tier: string;
  locked: boolean;
  kind: 'IMAGE' | 'VIDEO';
  durationSec: number | null;
  url: string;
  thumbnailUrl: string | null;
}

export interface CaptionPresetDto {
  id: string;
  name: string;
  description: string;
  tier: 'basic' | 'pro';
  style: CaptionStyle;
  locked: boolean;
}

export interface Render {
  id: string;
  projectId: string;
  status: TtsJob['status'];
  progress: number;
  quality: string;
  fps: number;
  aspectRatio: string;
  width: number;
  height: number;
  watermark: boolean;
  durationSec: number | null;
  sizeBytes: number | null;
  url: string | null;
  downloadUrl: string | null;
  thumbnailUrl: string | null;
  subtitles: Record<string, string>;
  notices: string[];
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
  expired: boolean;
}

export interface PlanDto extends PlanLimits {
  revenueCatEntitlement: string | null;
}

export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}
