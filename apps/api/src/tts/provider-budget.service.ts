import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.module';
import { MailService } from '../mail/mail.service';
import { AuditService } from '../audit/audit.service';
import { ErrorReporter } from '../errors/error-reporter.service';
import { monthPeriod } from '../plans/plans.service';
import { ProviderRegistry } from './provider-registry.service';
import type { TtsProvider } from '../generated/prisma/client';

export interface BudgetStatus {
  budgetUsd: number | null;
  /** Completed cost + estimated cost of queued/processing work this month. */
  spentUsd: number;
  pct: number | null;
  exceeded: boolean;
}

const THRESHOLDS = [0.8, 1] as const;
const CACHE_MS = 10_000;

/**
 * Hard monthly spend cap per TTS provider (set in the admin panel). When the cap would be
 * exceeded, new work is routed to an equivalent voice on another provider or rejected with
 * PROVIDER_UNAVAILABLE. Queued and running jobs count with their estimated cost, so a burst of
 * requests cannot overshoot the cap. Super admins get one e-mail per provider per month at 80 %
 * and at 100 %; both are also written to the audit log.
 */
@Injectable()
export class ProviderBudgetService {
  private readonly logger = new Logger(ProviderBudgetService.name);
  private readonly cache = new Map<string, { at: number; spent: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly reporter: ErrorReporter,
    private readonly registry: ProviderRegistry,
  ) {}

  invalidate(providerId?: string): void {
    if (providerId) this.cache.delete(providerId);
    else this.cache.clear();
  }

  async spentThisMonth(provider: TtsProvider, fresh = false): Promise<number> {
    const hit = this.cache.get(provider.id);
    if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.spent;
    const { start } = monthPeriod();
    const rows = await this.prisma.$queryRaw<{ model: string; completed: number; pending_chars: bigint }[]>`
      SELECT model,
             COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN "costUsd" ELSE 0 END), 0)::float AS completed,
             COALESCE(SUM(CASE WHEN status IN ('QUEUED', 'PROCESSING') THEN "billableChars" ELSE 0 END), 0) AS pending_chars
        FROM "TtsJob"
       WHERE provider = ${provider.id} AND "createdAt" >= ${start}
       GROUP BY model`;
    const evaluations = await this.prisma.evaluationSample.aggregate({
      where: { provider: provider.id, createdAt: { gte: start }, status: 'COMPLETED' },
      _sum: { costUsd: true },
    });
    let spent = evaluations._sum.costUsd ?? 0;
    for (const r of rows) {
      spent += r.completed;
      spent += (Number(r.pending_chars) * this.registry.pricingFor(provider, r.model).usdPerMillionChars) / 1e6;
    }
    this.cache.set(provider.id, { at: Date.now(), spent });
    return spent;
  }

  async status(provider: TtsProvider): Promise<BudgetStatus> {
    const spentUsd = await this.spentThisMonth(provider);
    const budgetUsd = provider.monthlyBudgetUsd ?? null;
    if (!budgetUsd) return { budgetUsd: null, spentUsd, pct: null, exceeded: false };
    return { budgetUsd, spentUsd, pct: spentUsd / budgetUsd, exceeded: spentUsd >= budgetUsd };
  }

  /** True when accepting `estimatedCostUsd` more would exceed the provider's monthly cap. */
  async wouldExceed(provider: TtsProvider, estimatedCostUsd: number): Promise<boolean> {
    if (!provider.monthlyBudgetUsd) return false;
    const spent = await this.spentThisMonth(provider, true);
    const exceeds = spent + estimatedCostUsd > provider.monthlyBudgetUsd;
    if (exceeds) await this.checkThresholds(provider, Math.max(spent, provider.monthlyBudgetUsd));
    return exceeds;
  }

  /** Called after money was spent; sends the 80 % / 100 % alerts once per month. */
  async afterSpend(providerId: string): Promise<void> {
    this.invalidate(providerId);
    const provider = await this.prisma.ttsProvider.findUnique({ where: { id: providerId } });
    if (!provider?.monthlyBudgetUsd) return;
    await this.checkThresholds(provider, await this.spentThisMonth(provider, true));
  }

  private async checkThresholds(provider: TtsProvider, spent: number): Promise<void> {
    const budget = provider.monthlyBudgetUsd;
    if (!budget) return;
    const month = monthPeriod().start.toISOString().slice(0, 7);
    for (const t of THRESHOLDS) {
      if (spent < budget * t) continue;
      const key = `vox:budget-alert:${provider.id}:${month}:${t}`;
      const first = await this.redis.client.set(key, '1', 'EX', 40 * 86400, 'NX');
      if (first !== 'OK') continue;
      const pct = Math.round((spent / budget) * 100);
      const exceeded = t >= 1;
      const subject = exceeded
        ? `${provider.name}: monthly budget reached – new generations are rerouted or paused`
        : `${provider.name}: ${pct}% of the monthly budget used`;
      const lines = [
        `Provider: ${provider.name} (${provider.id})`,
        `Spent this month (incl. queued work): $${spent.toFixed(2)} of $${budget.toFixed(2)} (${pct}%).`,
        exceeded
          ? 'New text-to-speech jobs for this provider are sent to an equivalent voice on another enabled provider, or rejected if none is available. Raise the budget in the admin panel → TTS providers to resume.'
          : 'When the budget is reached, new jobs for this provider will be rerouted or paused.',
      ];
      const admins = await this.prisma.user.findMany({ where: { role: 'SUPER_ADMIN', blockedAt: null }, select: { email: true } });
      await this.mail.sendAdminAlert(admins.map((a) => a.email), subject, lines).catch((e) => this.logger.error(`Budget alert e-mail failed: ${(e as Error).message}`));
      await this.audit.log(null, {
        action: exceeded ? 'provider.budget_exceeded' : 'provider.budget_warning',
        targetType: 'TtsProvider',
        targetId: provider.id,
        metadata: { spentUsd: Math.round(spent * 100) / 100, budgetUsd: budget, pct, threshold: t },
      });
      if (exceeded) {
        await this.reporter.report('budget', Object.assign(new Error(subject), { code: 'BUDGET_EXCEEDED' }), { provider: provider.id, spentUsd: spent, budgetUsd: budget });
      }
      this.logger.warn(subject);
    }
  }
}
