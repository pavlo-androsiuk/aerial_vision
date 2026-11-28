export interface Me {
  id: string;
  email: string;
  displayName: string | null;
  role: 'USER' | 'ADMIN' | 'SUPER_ADMIN';
}

export interface AdminUserRow {
  id: string;
  email: string;
  displayName: string | null;
  username: string | null;
  role: 'USER' | 'ADMIN' | 'SUPER_ADMIN';
  planCode: 'FREE' | 'PRO' | 'BUSINESS';
  blockedAt: string | null;
  emailVerifiedAt: string | null;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface Plan {
  code: 'FREE' | 'PRO' | 'BUSINESS';
  name: string;
  monthlyCredits: number;
  dailyGenerations: number | null;
  maxCharsPerGeneration: number;
  maxProjects: number | null;
  voiceTiers: string[];
  allCaptionStyles: boolean;
  watermark: boolean;
  maxExportShortEdge: number;
  allow60fps: boolean;
  customBackgrounds: boolean;
  monthlyRenderSeconds: number;
  maxUploadMb: number;
  priority: number;
  projectHistory: boolean;
  extraExports: boolean;
  retentionDays: number;
  priceMonthlyUsd: number;
  revenueCatEntitlement: string | null;
}

export interface Provider {
  id: string;
  name: string;
  enabled: boolean;
  configured: boolean;
  priority: Record<string, number>;
  pricing: Record<string, { usdPerMillionChars: number; creditMultiplier: number }>;
  defaultModels: Record<string, string>;
  monthlyBudgetUsd: number | null;
  capabilities: { wordTimestamps: string; pauses: string; pitch: unknown; style: boolean; languageLock: boolean };
  voices: { enabled: number; disabled: number };
  month: { jobs: number; failed: number; chars: number; costUsd: number; budgetUsedPct: number | null; spentInclQueuedUsd: number; budgetExceeded: boolean };
}

export interface Voice {
  id: string;
  name: string;
  provider: string;
  providerVoiceId: string;
  providerModel: string | null;
  language: string;
  locale: string;
  gender: string;
  profile: string;
  tier: string;
  description: string;
  enabled: boolean;
  sortOrder: number;
  qualityScore: number | null;
  lastWer: number | null;
  providerConfigured: boolean;
  ttsProvider: { name: string; enabled: boolean };
}
