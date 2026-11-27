import { PlanCode, VoiceTier } from '../constants';

/**
 * Plan limits. These are DEFAULTS used to seed the database – the live values are edited
 * by administrators in the admin panel (table `Plan`) and always enforced by the backend.
 *
 * Credits: 1 credit ≈ 1 character synthesised with a standard-cost model. Models that are
 * cheaper/more expensive at the provider carry a multiplier (see provider pricing), so the
 * limit tracks real provider cost instead of a flat character count.
 */
export interface PlanLimits {
  code: PlanCode;
  name: string;
  monthlyCredits: number;
  /** Max generations per day (null = no daily cap besides credits). */
  dailyGenerations: number | null;
  maxCharsPerGeneration: number;
  maxProjects: number | null;
  voiceTiers: VoiceTier[];
  allCaptionStyles: boolean;
  watermark: boolean;
  maxExportShortEdge: 720 | 1080;
  allow60fps: boolean;
  customBackgrounds: boolean;
  /** Seconds of rendered video per month. */
  monthlyRenderSeconds: number;
  maxUploadMb: number;
  priority: number;
  projectHistory: boolean;
  extraExports: boolean;
  /** Days generated files are kept before automatic deletion. */
  retentionDays: number;
  /** Suggested store prices (informational; real prices live in App Store Connect / Play Console). */
  priceMonthlyUsd: number;
}

export const DEFAULT_PLANS: Record<PlanCode, PlanLimits> = {
  FREE: {
    code: 'FREE',
    name: 'Free',
    monthlyCredits: 3_000,
    dailyGenerations: 5,
    maxCharsPerGeneration: 1_000,
    maxProjects: 3,
    voiceTiers: ['basic'],
    allCaptionStyles: false,
    watermark: true,
    maxExportShortEdge: 720,
    allow60fps: false,
    customBackgrounds: false,
    monthlyRenderSeconds: 180,
    maxUploadMb: 25,
    priority: 1,
    projectHistory: false,
    extraExports: false,
    retentionDays: 7,
    priceMonthlyUsd: 0,
  },
  PRO: {
    code: 'PRO',
    name: 'Pro',
    monthlyCredits: 40_000,
    dailyGenerations: null,
    maxCharsPerGeneration: 5_000,
    maxProjects: 200,
    voiceTiers: ['basic', 'standard'],
    allCaptionStyles: true,
    watermark: false,
    maxExportShortEdge: 1080,
    allow60fps: false,
    customBackgrounds: true,
    monthlyRenderSeconds: 3_600,
    maxUploadMb: 200,
    priority: 5,
    projectHistory: true,
    extraExports: false,
    retentionDays: 90,
    priceMonthlyUsd: 9.99,
  },
  BUSINESS: {
    code: 'BUSINESS',
    name: 'Business',
    monthlyCredits: 150_000,
    dailyGenerations: null,
    maxCharsPerGeneration: 20_000,
    maxProjects: null,
    voiceTiers: ['basic', 'standard', 'premium'],
    allCaptionStyles: true,
    watermark: false,
    maxExportShortEdge: 1080,
    allow60fps: true,
    customBackgrounds: true,
    monthlyRenderSeconds: 18_000,
    maxUploadMb: 500,
    priority: 10,
    projectHistory: true,
    extraExports: true,
    retentionDays: 365,
    priceMonthlyUsd: 39.99,
  },
};

export function canUseVoiceTier(plan: Pick<PlanLimits, 'voiceTiers'>, tier: VoiceTier): boolean {
  return plan.voiceTiers.includes(tier);
}

/** Credits charged for a generation. */
export function creditsFor(billableChars: number, creditMultiplier = 1): number {
  return Math.max(1, Math.ceil(billableChars * creditMultiplier));
}

/** Provider cost in USD for a generation. */
export function providerCostUsd(billableChars: number, usdPerMillionChars: number): number {
  return Math.round(((billableChars * usdPerMillionChars) / 1_000_000) * 1e6) / 1e6;
}

/**
 * Worst-case gross margin check used by the admin panel: what the plan costs us if a user
 * consumes every credit with the most expensive enabled model.
 */
export function worstCaseMonthlyCostUsd(plan: Pick<PlanLimits, 'monthlyCredits'>, maxUsdPerMillionChars: number): number {
  return providerCostUsd(plan.monthlyCredits, maxUsdPerMillionChars);
}
