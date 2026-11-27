import { Global, Injectable, Module } from '@nestjs/common';
import { DEFAULT_PLANS, PlanCode, PlanLimits, VoiceTier } from '@vox/shared';
import { PrismaService } from '../prisma/prisma.service';
import { Errors } from '../common/errors';
import type { Plan } from '../generated/prisma/client';

export interface Entitlements {
  plan: PlanLimits;
  creditLimit: number;
  creditsUsed: number;
  creditsReserved: number;
  creditsRemaining: number;
  generationsThisPeriod: number;
  generationsToday: number;
  renderSecondsUsed: number;
  renderSecondsLimit: number;
  periodStart: Date;
  periodEnd: Date;
}

export function monthPeriod(now = new Date()): { start: Date; end: Date } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start, end };
}

function toLimits(p: Plan): PlanLimits {
  return {
    code: p.code,
    name: p.name,
    monthlyCredits: p.monthlyCredits,
    dailyGenerations: p.dailyGenerations,
    maxCharsPerGeneration: p.maxCharsPerGeneration,
    maxProjects: p.maxProjects,
    voiceTiers: p.voiceTiers as VoiceTier[],
    allCaptionStyles: p.allCaptionStyles,
    watermark: p.watermark,
    maxExportShortEdge: p.maxExportShortEdge === 720 ? 720 : 1080,
    allow60fps: p.allow60fps,
    customBackgrounds: p.customBackgrounds,
    monthlyRenderSeconds: p.monthlyRenderSeconds,
    maxUploadMb: p.maxUploadMb,
    priority: p.priority,
    projectHistory: p.projectHistory,
    extraExports: p.extraExports,
    retentionDays: p.retentionDays,
    priceMonthlyUsd: p.priceMonthlyUsd,
  };
}

/**
 * Plan limits and credit accounting. Credits are reserved atomically when a job is queued
 * (so parallel requests cannot overspend), then committed with the real amount on success
 * or released on failure.
 */
@Injectable()
export class PlansService {
  private cache = new Map<string, { at: number; plan: PlanLimits }>();
  constructor(private readonly prisma: PrismaService) {}

  invalidate(): void {
    this.cache.clear();
  }

  async getPlan(code: PlanCode): Promise<PlanLimits> {
    const hit = this.cache.get(code);
    if (hit && Date.now() - hit.at < 30_000) return hit.plan;
    const row = await this.prisma.plan.findUnique({ where: { code } });
    const plan = row ? toLimits(row) : DEFAULT_PLANS[code];
    this.cache.set(code, { at: Date.now(), plan });
    return plan;
  }

  async listPlans(): Promise<(PlanLimits & { revenueCatEntitlement: string | null })[]> {
    const rows = await this.prisma.plan.findMany({ orderBy: { priority: 'asc' } });
    return rows.map((r) => ({ ...toLimits(r), revenueCatEntitlement: r.revenueCatEntitlement }));
  }

  /** Current usage period row; created race-free (concurrent requests may hit a new month together). */
  private async period(userId: string) {
    const { start, end } = monthPeriod();
    const existing = await this.prisma.usagePeriod.findUnique({ where: { userId_periodStart: { userId, periodStart: start } } });
    if (existing) return existing;
    await this.prisma.$executeRaw`
      INSERT INTO "UsagePeriod" ("id", "userId", "periodStart", "periodEnd")
      VALUES (${`up_${userId}_${start.getTime()}`}, ${userId}, ${start}, ${end})
      ON CONFLICT ("userId", "periodStart") DO NOTHING`;
    return this.prisma.usagePeriod.findUniqueOrThrow({ where: { userId_periodStart: { userId, periodStart: start } } });
  }

  async entitlements(userId: string): Promise<Entitlements> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { planCode: true, creditLimitOverride: true, bonusCredits: true } });
    const plan = await this.getPlan(user.planCode);
    const p = await this.period(userId);
    const dayStart = new Date();
    dayStart.setUTCHours(0, 0, 0, 0);
    const generationsToday = await this.prisma.ttsJob.count({ where: { userId, isPreview: false, createdAt: { gte: dayStart } } });
    const creditLimit = (user.creditLimitOverride ?? plan.monthlyCredits) + user.bonusCredits;
    return {
      plan,
      creditLimit,
      creditsUsed: p.creditsUsed,
      creditsReserved: p.creditsReserved,
      creditsRemaining: Math.max(0, creditLimit - p.creditsUsed - p.creditsReserved),
      generationsThisPeriod: p.generations,
      generationsToday,
      renderSecondsUsed: p.renderSeconds,
      renderSecondsLimit: plan.monthlyRenderSeconds,
      periodStart: p.periodStart,
      periodEnd: p.periodEnd,
    };
  }

  /** Atomically reserves credits; throws QUOTA_EXCEEDED if the user would go over the limit. */
  async reserveCredits(userId: string, credits: number): Promise<void> {
    const ent = await this.entitlements(userId);
    const updated = await this.prisma.$executeRaw`
      UPDATE "UsagePeriod"
         SET "creditsReserved" = "creditsReserved" + ${credits}
       WHERE "userId" = ${userId}
         AND "periodStart" = ${ent.periodStart}
         AND "creditsUsed" + "creditsReserved" + ${credits} <= ${ent.creditLimit}`;
    if (updated === 0) {
      throw Errors.quota('QUOTA_EXCEEDED', 'Not enough credits left this month', {
        required: credits,
        remaining: ent.creditsRemaining,
        resetsAt: ent.periodEnd.toISOString(),
      });
    }
  }

  async commitCredits(userId: string, periodStart: Date | null, reserved: number, used: number, costUsd: number, countGeneration: boolean): Promise<void> {
    const start = periodStart ?? monthPeriod().start;
    await this.prisma.$executeRaw`
      UPDATE "UsagePeriod"
         SET "creditsReserved" = GREATEST(0, "creditsReserved" - ${reserved}),
             "creditsUsed" = "creditsUsed" + ${used},
             "generations" = "generations" + ${countGeneration ? 1 : 0},
             "costUsd" = "costUsd" + ${costUsd}
       WHERE "userId" = ${userId} AND "periodStart" = ${start}`;
  }

  async releaseCredits(userId: string, periodStart: Date | null, reserved: number): Promise<void> {
    const start = periodStart ?? monthPeriod().start;
    await this.prisma.$executeRaw`
      UPDATE "UsagePeriod" SET "creditsReserved" = GREATEST(0, "creditsReserved" - ${reserved})
       WHERE "userId" = ${userId} AND "periodStart" = ${start}`;
  }

  async addRenderSeconds(userId: string, seconds: number): Promise<void> {
    const { start } = monthPeriod();
    await this.period(userId);
    await this.prisma.$executeRaw`
      UPDATE "UsagePeriod" SET "renderSeconds" = "renderSeconds" + ${seconds}
       WHERE "userId" = ${userId} AND "periodStart" = ${start}`;
  }

  assertDailyLimit(ent: Entitlements): void {
    if (ent.plan.dailyGenerations !== null && ent.generationsToday >= ent.plan.dailyGenerations) {
      throw Errors.quota('DAILY_LIMIT', `Daily limit of ${ent.plan.dailyGenerations} generations reached`, { limit: ent.plan.dailyGenerations });
    }
  }
}

@Global()
@Module({ providers: [PlansService], exports: [PlansService] })
export class PlansModule {}
