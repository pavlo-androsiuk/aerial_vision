import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { adminPlanUpdateSchema, adminProviderUpdateSchema, adminUpdateUserSchema, adminVoiceSchema, PlanCode, voiceSettingsSchema } from '@vox/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { AuditService } from '../audit/audit.service';
import { TokenService } from '../auth/token.service';
import { ProviderRegistry } from '../tts/provider-registry.service';
import { VoicesService } from '../voices/voices.service';
import { ProviderBudgetService } from '../tts/provider-budget.service';
import { AuthUser } from '../common/decorators';
import { Errors } from '../common/errors';
import { QUEUES } from '../queue/queues';
import type { Prisma } from '../generated/prisma/client';
import { monthPeriod } from '../plans/plans.service';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly audit: AuditService,
    private readonly tokens: TokenService,
    private readonly registry: ProviderRegistry,
    private readonly voices: VoicesService,
    private readonly budget: ProviderBudgetService,
    @InjectQueue(QUEUES.tts) private readonly ttsQueue: Queue,
    @InjectQueue(QUEUES.render) private readonly renderQueue: Queue,
  ) {}

  // ------------------------------------------------------------------ stats
  async stats() {
    const now = Date.now();
    const d7 = new Date(now - 7 * 86400_000);
    const d30 = new Date(now - 30 * 86400_000);
    const dayStart = new Date();
    dayStart.setUTCHours(0, 0, 0, 0);
    const { start } = monthPeriod();
    const [users, new7, new30, byPlan, blocked, jobsToday, failedToday, rendersToday, active30, monthCost, monthChars, subs, plans, ttsCounts, renderCounts] =
      await Promise.all([
        this.prisma.user.count(),
        this.prisma.user.count({ where: { createdAt: { gte: d7 } } }),
        this.prisma.user.count({ where: { createdAt: { gte: d30 } } }),
        this.prisma.user.groupBy({ by: ['planCode'], _count: { _all: true } }),
        this.prisma.user.count({ where: { blockedAt: { not: null } } }),
        this.prisma.ttsJob.count({ where: { createdAt: { gte: dayStart } } }),
        this.prisma.ttsJob.count({ where: { createdAt: { gte: dayStart }, status: 'FAILED' } }),
        this.prisma.renderJob.count({ where: { createdAt: { gte: dayStart } } }),
        this.prisma.ttsJob.findMany({ where: { createdAt: { gte: d30 } }, distinct: ['userId'], select: { userId: true } }),
        this.prisma.ttsJob.groupBy({ by: ['provider'], where: { createdAt: { gte: start }, status: 'COMPLETED' }, _sum: { costUsd: true, billableChars: true }, _count: { _all: true } }),
        this.prisma.ttsJob.aggregate({ where: { createdAt: { gte: start }, status: 'COMPLETED' }, _sum: { billableChars: true, costUsd: true } }),
        this.prisma.subscription.groupBy({ by: ['planCode'], where: { status: { in: ['ACTIVE', 'GRACE_PERIOD', 'CANCELED'] }, store: { in: ['APP_STORE', 'PLAY_STORE', 'STRIPE'] } }, _count: { _all: true } }),
        this.plans.listPlans(),
        this.ttsQueue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'prioritized'),
        this.renderQueue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'prioritized'),
      ]);
    const price = new Map(plans.map((p) => [p.code, p.priceMonthlyUsd]));
    const providerRows = await this.prisma.ttsProvider.findMany({ where: { monthlyBudgetUsd: { not: null } } });
    const budgets = await Promise.all(
      providerRows.map(async (p) => {
        const b = await this.budget.status(p);
        return { provider: p.id, name: p.name, budgetUsd: b.budgetUsd, spentUsd: round2(b.spentUsd), pct: b.pct === null ? null : Math.round(b.pct * 100), exceeded: b.exceeded };
      }),
    );
    const mrr = subs.reduce((s, r) => s + (price.get(r.planCode) ?? 0) * r._count._all, 0);
    return {
      users: { total: users, new7d: new7, new30d: new30, blocked, active30d: active30.length, byPlan: Object.fromEntries(byPlan.map((r) => [r.planCode, r._count._all])) },
      today: { generations: jobsToday, failedGenerations: failedToday, renders: rendersToday },
      month: {
        billableChars: monthChars._sum.billableChars ?? 0,
        providerCostUsd: round2(monthChars._sum.costUsd ?? 0),
        byProvider: monthCost.map((r) => ({ provider: r.provider, jobs: r._count._all, chars: r._sum.billableChars ?? 0, costUsd: round2(r._sum.costUsd ?? 0) })),
        estimatedMrrUsd: round2(mrr),
        estimatedNetMrrUsd: round2(mrr * 0.7),
      },
      subscriptions: Object.fromEntries(subs.map((r) => [r.planCode, r._count._all])),
      queues: { tts: ttsCounts, render: renderCounts },
      budgets,
    };
  }

  async usage(days: number) {
    const since = new Date(Date.now() - Math.min(365, Math.max(1, days)) * 86400_000);
    const rows = await this.prisma.$queryRaw<{ day: Date; provider: string; jobs: bigint; chars: bigint; cost: number; failed: bigint }[]>`
      SELECT date_trunc('day', "createdAt") AS day, provider,
             COUNT(*) AS jobs,
             COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN "billableChars" ELSE 0 END), 0) AS chars,
             COALESCE(SUM("costUsd"), 0)::float AS cost,
             COUNT(*) FILTER (WHERE status = 'FAILED') AS failed
        FROM "TtsJob"
       WHERE "createdAt" >= ${since}
       GROUP BY 1, 2
       ORDER BY 1 ASC`;
    const renders = await this.prisma.$queryRaw<{ day: Date; renders: bigint; seconds: number }[]>`
      SELECT date_trunc('day', "createdAt") AS day, COUNT(*) AS renders, COALESCE(SUM("durationSec"), 0)::float AS seconds
        FROM "RenderJob" WHERE "createdAt" >= ${since} GROUP BY 1 ORDER BY 1 ASC`;
    const topUsers = await this.prisma.ttsJob.groupBy({
      by: ['userId'],
      where: { createdAt: { gte: since }, status: 'COMPLETED' },
      _sum: { costUsd: true, billableChars: true },
      orderBy: { _sum: { costUsd: 'desc' } },
      take: 10,
    });
    const emails = new Map((await this.prisma.user.findMany({ where: { id: { in: topUsers.map((t) => t.userId) } }, select: { id: true, email: true, planCode: true } })).map((u) => [u.id, u]));
    return {
      tts: rows.map((r) => ({ day: r.day.toISOString().slice(0, 10), provider: r.provider, jobs: Number(r.jobs), chars: Number(r.chars), costUsd: round2(r.cost), failed: Number(r.failed) })),
      renders: renders.map((r) => ({ day: r.day.toISOString().slice(0, 10), renders: Number(r.renders), seconds: Math.round(r.seconds) })),
      topUsers: topUsers.map((t) => ({
        userId: t.userId,
        email: emails.get(t.userId)?.email ?? '(deleted)',
        planCode: emails.get(t.userId)?.planCode ?? null,
        chars: t._sum.billableChars ?? 0,
        costUsd: round2(t._sum.costUsd ?? 0),
      })),
    };
  }

  // ------------------------------------------------------------------ users
  async listUsers(q: { q?: string; plan?: string; role?: string; blocked?: string; cursor?: string; limit?: number }) {
    const limit = Math.min(100, q.limit ?? 25);
    const where: Prisma.UserWhereInput = {
      ...(q.q ? { OR: [{ email: { contains: q.q, mode: 'insensitive' } }, { displayName: { contains: q.q, mode: 'insensitive' } }, { username: { contains: q.q, mode: 'insensitive' } }, { id: q.q }] } : {}),
      ...(q.plan ? { planCode: q.plan as PlanCode } : {}),
      ...(q.role ? { role: q.role as 'USER' } : {}),
      ...(q.blocked === 'true' ? { blockedAt: { not: null } } : q.blocked === 'false' ? { blockedAt: null } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
        select: { id: true, email: true, displayName: true, username: true, role: true, planCode: true, blockedAt: true, emailVerifiedAt: true, createdAt: true, lastLoginAt: true },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items: rows.slice(0, limit), total, nextCursor: rows.length > limit ? rows[limit - 1]!.id : null };
  }

  async userDetail(id: string) {
    const u = await this.prisma.user.findUnique({
      where: { id },
      include: { subscription: true, identities: { select: { provider: true, createdAt: true } }, usagePeriods: { orderBy: { periodStart: 'desc' }, take: 6 } },
    });
    if (!u) throw Errors.notFound('User');
    const [jobs, renders, ent, projects] = await Promise.all([
      this.prisma.ttsJob.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, status: true, language: true, provider: true, billableChars: true, costUsd: true, createdAt: true, errorCode: true, isPreview: true } }),
      this.prisma.renderJob.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, status: true, quality: true, aspectRatio: true, durationSec: true, createdAt: true, errorCode: true } }),
      this.plans.entitlements(id),
      this.prisma.project.count({ where: { userId: id } }),
    ]);
    const { passwordHash, ...safe } = u;
    return { ...safe, hasPassword: !!passwordHash, jobs, renders, projects, entitlements: { ...ent, plan: ent.plan.code } };
  }

  async updateUser(actor: AuthUser, id: string, input: z.infer<typeof adminUpdateUserSchema>, ip?: string) {
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target) throw Errors.notFound('User');
    const actorIsSuper = actor.role === 'SUPER_ADMIN';
    if (target.id === actor.id && (input.role !== undefined || input.blocked !== undefined)) throw Errors.forbidden('You cannot change your own role or block yourself');
    if (target.role !== 'USER' && !actorIsSuper) throw Errors.forbidden('Only a super admin can modify administrators');
    if (input.role !== undefined && !actorIsSuper) throw Errors.forbidden('Only a super admin can change roles');
    if (input.role !== undefined && target.role === 'SUPER_ADMIN' && input.role !== 'SUPER_ADMIN') {
      const supers = await this.prisma.user.count({ where: { role: 'SUPER_ADMIN' } });
      if (supers <= 1) throw Errors.forbidden('Cannot demote the last super admin');
    }

    const data: Prisma.UserUpdateInput = {};
    const changes: Record<string, unknown> = {};
    if (input.role !== undefined && input.role !== target.role) {
      data.role = input.role;
      changes.role = { from: target.role, to: input.role };
    }
    if (input.blocked !== undefined && input.blocked !== !!target.blockedAt) {
      data.blockedAt = input.blocked ? new Date() : null;
      data.blockReason = input.blocked ? input.blockReason ?? null : null;
      changes.blocked = { to: input.blocked, reason: input.blockReason };
    }
    if (input.creditLimitOverride !== undefined) {
      data.creditLimitOverride = input.creditLimitOverride;
      changes.creditLimitOverride = { from: target.creditLimitOverride, to: input.creditLimitOverride };
    }
    if (input.bonusCredits !== undefined) {
      data.bonusCredits = input.bonusCredits;
      changes.bonusCredits = { from: target.bonusCredits, to: input.bonusCredits };
    }
    if (input.planCode !== undefined && input.planCode !== target.planCode) {
      data.planCode = input.planCode;
      changes.planCode = { from: target.planCode, to: input.planCode };
    }
    await this.prisma.user.update({ where: { id }, data });
    if (input.planCode !== undefined) {
      if (input.planCode === 'FREE') await this.prisma.subscription.deleteMany({ where: { userId: id, store: 'ADMIN' } });
      else
        await this.prisma.subscription.upsert({
          where: { userId: id },
          create: { userId: id, planCode: input.planCode, status: 'ACTIVE', store: 'ADMIN', willRenew: false },
          update: { planCode: input.planCode, status: 'ACTIVE', store: 'ADMIN' },
        });
    }
    if (input.blocked === true || (input.role !== undefined && input.role !== target.role)) await this.tokens.revokeAll(id);
    await this.audit.log(actor, { action: 'admin.user.update', targetType: 'User', targetId: id, metadata: { email: target.email, ...changes }, ip });
    return this.userDetail(id);
  }

  // ------------------------------------------------------------------ plans
  async updatePlan(actor: AuthUser, code: PlanCode, input: z.infer<typeof adminPlanUpdateSchema>, ip?: string) {
    const before = await this.prisma.plan.findUnique({ where: { code } });
    if (!before) throw Errors.notFound('Plan');
    const after = await this.prisma.plan.update({ where: { code }, data: input });
    this.plans.invalidate();
    await this.audit.log(actor, { action: 'admin.plan.update', targetType: 'Plan', targetId: code, metadata: { changes: diff(before, after) }, ip });
    return after;
  }

  // ------------------------------------------------------------------ providers
  async listProviders() {
    const { start } = monthPeriod();
    const [rows, cost, voiceCounts] = await Promise.all([
      this.prisma.ttsProvider.findMany({ orderBy: { id: 'asc' } }),
      this.prisma.ttsJob.groupBy({ by: ['provider'], where: { createdAt: { gte: start } }, _sum: { costUsd: true, billableChars: true }, _count: { _all: true } }),
      this.prisma.voice.groupBy({ by: ['provider', 'enabled'], _count: { _all: true } }),
    ]);
    const failures = await this.prisma.ttsJob.groupBy({ by: ['provider'], where: { createdAt: { gte: start }, status: 'FAILED' }, _count: { _all: true } });
    const budgets = new Map(await Promise.all(rows.map(async (p) => [p.id, await this.budget.status(p)] as const)));
    return rows.map((p) => {
      const b = budgets.get(p.id)!;
      const c = cost.find((x) => x.provider === p.id);
      const f = failures.find((x) => x.provider === p.id);
      const adapter = this.registry.adapter(p.id);
      return {
        ...p,
        configured: adapter.isConfigured(),
        capabilities: adapter.capabilities,
        voices: {
          enabled: voiceCounts.find((v) => v.provider === p.id && v.enabled)?._count._all ?? 0,
          disabled: voiceCounts.find((v) => v.provider === p.id && !v.enabled)?._count._all ?? 0,
        },
        month: {
          jobs: c?._count._all ?? 0,
          failed: f?._count._all ?? 0,
          chars: c?._sum.billableChars ?? 0,
          costUsd: round2(c?._sum.costUsd ?? 0),
          budgetUsedPct: b.pct === null ? null : Math.round(b.pct * 100),
          spentInclQueuedUsd: round2(b.spentUsd),
          budgetExceeded: b.exceeded,
        },
      };
    });
  }

  async updateProvider(actor: AuthUser, id: string, input: z.infer<typeof adminProviderUpdateSchema>, ip?: string) {
    const before = await this.prisma.ttsProvider.findUnique({ where: { id } });
    if (!before) throw Errors.notFound('Provider');
    const after = await this.prisma.ttsProvider.update({
      where: { id },
      data: {
        enabled: input.enabled,
        pricing: input.pricing ? { ...(before.pricing as object), ...input.pricing } : undefined,
        priority: input.priority ? { ...(before.priority as object), ...input.priority } : undefined,
        monthlyBudgetUsd: input.monthlyBudgetUsd,
      },
    });
    this.budget.invalidate(id);
    await this.audit.log(actor, { action: 'admin.provider.update', targetType: 'TtsProvider', targetId: id, metadata: { changes: diff(before, after) }, ip });
    return after;
  }

  async updateProviderModels(actor: AuthUser, id: string, models: Record<string, string>, ip?: string) {
    const before = await this.prisma.ttsProvider.findUnique({ where: { id } });
    if (!before) throw Errors.notFound('Provider');
    const after = await this.prisma.ttsProvider.update({ where: { id }, data: { defaultModels: { ...(before.defaultModels as object), ...models } } });
    await this.audit.log(actor, { action: 'admin.provider.models', targetType: 'TtsProvider', targetId: id, metadata: { from: before.defaultModels, to: after.defaultModels }, ip });
    return after;
  }

  // ------------------------------------------------------------------ voices
  async listVoices(language?: string) {
    const rows = await this.prisma.voice.findMany({
      where: language ? { language } : {},
      include: { ttsProvider: { select: { name: true, enabled: true } } },
      orderBy: [{ language: 'asc' }, { locale: 'asc' }, { sortOrder: 'asc' }],
    });
    return rows.map((v) => ({ ...v, providerConfigured: this.registry.adapter(v.provider).isConfigured() }));
  }

  async createVoice(actor: AuthUser, input: z.infer<typeof adminVoiceSchema>, ip?: string) {
    const v = await this.prisma.voice.create({ data: { ...input, defaultSettings: voiceSettingsSchema.parse(input.defaultSettings ?? {}) } });
    await this.audit.log(actor, { action: 'admin.voice.create', targetType: 'Voice', targetId: v.id, metadata: { name: v.name, provider: v.provider, language: v.language }, ip });
    return v;
  }

  async updateVoice(actor: AuthUser, id: string, input: Partial<z.infer<typeof adminVoiceSchema>>, ip?: string) {
    const before = await this.prisma.voice.findUnique({ where: { id } });
    if (!before) throw Errors.notFound('Voice');
    const resetSample = (input.providerVoiceId && input.providerVoiceId !== before.providerVoiceId) || (input.providerModel !== undefined && input.providerModel !== before.providerModel);
    const after = await this.prisma.voice.update({
      where: { id },
      data: {
        ...input,
        defaultSettings: input.defaultSettings ? voiceSettingsSchema.parse({ ...(before.defaultSettings as object), ...input.defaultSettings }) : undefined,
        ...(resetSample ? { sampleKey: null } : {}),
      },
    });
    await this.audit.log(actor, { action: 'admin.voice.update', targetType: 'Voice', targetId: id, metadata: { changes: diff(before, after) }, ip });
    return after;
  }

  async regenerateSample(actor: AuthUser, id: string, ip?: string) {
    const v = await this.prisma.voice.findUnique({ where: { id }, include: { ttsProvider: true } });
    if (!v) throw Errors.notFound('Voice');
    const key = await this.voices.generateSample(v, v.sampleText || (await this.voices.sampleUrl(id).then((s) => s.text).catch(() => 'Test')));
    await this.audit.log(actor, { action: 'admin.voice.sample', targetType: 'Voice', targetId: id, ip });
    return { sampleKey: key };
  }

  // ------------------------------------------------------------------ errors & audit
  async errors(q: { source?: string; cursor?: string }) {
    const rows = await this.prisma.errorEvent.findMany({
      where: q.source ? { source: q.source } : {},
      orderBy: { createdAt: 'desc' },
      take: 51,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const bySource = await this.prisma.errorEvent.groupBy({ by: ['source', 'code'], where: { createdAt: { gte: new Date(Date.now() - 7 * 86400_000) } }, _count: { _all: true }, orderBy: { _count: { id: 'desc' } }, take: 20 });
    return { items: rows.slice(0, 50), nextCursor: rows.length > 50 ? rows[49]!.id : null, summary7d: bySource.map((b) => ({ source: b.source, code: b.code, count: b._count._all })) };
  }

  async auditLogs(q: { action?: string; actorId?: string; targetId?: string; cursor?: string }) {
    const rows = await this.prisma.auditLog.findMany({
      where: { ...(q.action ? { action: { startsWith: q.action } } : {}), ...(q.actorId ? { actorId: q.actorId } : {}), ...(q.targetId ? { targetId: q.targetId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 51,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    return { items: rows.slice(0, 50), nextCursor: rows.length > 50 ? rows[49]!.id : null };
  }

  async retryFailedTts(actor: AuthUser, id: string, ip?: string) {
    const job = await this.prisma.ttsJob.findUnique({ where: { id } });
    if (!job) throw Errors.notFound('Generation');
    if (job.status !== 'FAILED') throw Errors.conflict('NOT_RETRYABLE', 'Only failed jobs can be retried');
    await this.plans.reserveCredits(job.userId, job.credits);
    await this.prisma.ttsJob.update({ where: { id }, data: { status: 'QUEUED', progress: 0, errorCode: null, errorMessage: null, creditsPeriodStart: monthPeriod().start } });
    await (await this.ttsQueue.getJob(id))?.remove().catch(() => undefined);
    await this.ttsQueue.add('synthesize', { jobId: id }, { jobId: id, attempts: 3, backoff: { type: 'exponential', delay: 5000 } });
    await this.audit.log(actor, { action: 'admin.tts.retry', targetType: 'TtsJob', targetId: id, ip });
    return { ok: true };
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function diff(a: object, b: object): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of Object.keys(b)) {
    if (k === 'updatedAt') continue;
    const x = (a as Record<string, unknown>)[k];
    const y = (b as Record<string, unknown>)[k];
    if (JSON.stringify(x) !== JSON.stringify(y)) out[k] = { from: x, to: y };
  }
  return out;
}
