import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { promises as fs } from 'node:fs';
import {
  analyzeText,
  canUseVoiceTier,
  CreateTtsJobInput,
  creditsFor,
  LanguageCode,
  PronunciationEntry,
  VoiceSettings,
  VoiceTier,
  WordTiming,
} from '@vox/shared';
import { z } from 'zod';
import { previewTtsSchema } from '@vox/shared';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { StorageService } from '../storage/storage.service';
import { AuthUser } from '../common/decorators';
import { Errors } from '../common/errors';
import { DEFAULT_JOB_OPTIONS, QUEUES, queuePriority } from '../queue/queues';
import { ProviderRegistry } from './provider-registry.service';
import { TtsPipelineService } from './tts-pipeline.service';
import { ProviderBudgetService } from './provider-budget.service';
import type { TtsJob, TtsProvider, Voice } from '../generated/prisma/client';

export interface TtsJobDto {
  id: string;
  status: string;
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
  /** exact = provider timestamps, aligned = forced alignment, estimated = limited accuracy */
  syncAccuracy: 'exact' | 'aligned' | 'estimated' | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
  expired: boolean;
}

export function syncAccuracy(source: string | null): TtsJobDto['syncAccuracy'] {
  return source === 'PROVIDER' ? 'exact' : source === 'FORCED_ALIGNMENT' ? 'aligned' : source === 'ESTIMATED' ? 'estimated' : null;
}

@Injectable()
export class TtsService {
  private readonly logger = new Logger(TtsService.name);
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly registry: ProviderRegistry,
    private readonly pipeline: TtsPipelineService,
    private readonly storage: StorageService,
    private readonly budget: ProviderBudgetService,
    @InjectQueue(QUEUES.tts) private readonly queue: Queue,
  ) {}

  async toDto(job: TtsJob, includeWords = false): Promise<TtsJobDto> {
    return {
      id: job.id,
      status: job.status,
      progress: job.progress,
      projectId: job.projectId,
      language: job.language,
      voiceId: job.voiceId,
      provider: job.provider,
      textPreview: job.text.slice(0, 160),
      billableChars: job.billableChars,
      credits: job.credits,
      durationSec: job.durationSec,
      audioUrl: job.audioKey && !job.expiredAt ? await this.storage.signedUrl(job.audioKey) : null,
      words: includeWords && job.wordTimings ? (job.wordTimings as unknown as WordTiming[]) : undefined,
      alignmentSource: job.alignmentSource,
      syncAccuracy: syncAccuracy(job.alignmentSource),
      errorCode: job.errorCode,
      errorMessage: job.errorMessage,
      createdAt: job.createdAt.toISOString(),
      completedAt: job.completedAt?.toISOString() ?? null,
      expired: !!job.expiredAt,
    };
  }

  /**
   * Resolves the voice the user picked. If its provider is disabled, not configured or would
   * exceed its monthly budget with this job, an equivalent voice on another provider is used.
   */
  async resolveVoice(voiceId: string, language: LanguageCode, billableChars = 0): Promise<{ voice: Voice; provider: TtsProvider; model: string }> {
    const voice = await this.prisma.voice.findFirst({ where: { id: voiceId, enabled: true }, include: { ttsProvider: true } });
    if (!voice) throw Errors.notFound('Voice');
    if (voice.language !== language) {
      throw Errors.validation({ voiceId: 'Voice language does not match the selected language' }, 'Voice language does not match the selected language');
    }
    const excluded: string[] = [];
    let v: (Voice & { ttsProvider: TtsProvider }) | null = voice;
    while (v) {
      const model = this.registry.modelFor(v, v.ttsProvider);
      const estimate = (billableChars * this.registry.pricingFor(v.ttsProvider, model).usdPerMillionChars) / 1e6;
      const usable = v.ttsProvider.enabled && this.registry.adapter(v.provider).isConfigured() && !(await this.budget.wouldExceed(v.ttsProvider, estimate));
      if (usable) return { voice: v, provider: v.ttsProvider, model };
      excluded.push(v.provider);
      const fallback = await this.registry.findFallbackVoice(voice, excluded);
      v = fallback ? ((await this.prisma.voice.findUniqueOrThrow({ where: { id: fallback.id }, include: { ttsProvider: true } })) as Voice & { ttsProvider: TtsProvider }) : null;
    }
    throw Errors.unavailable('PROVIDER_UNAVAILABLE', 'Voice service is temporarily unavailable. Please try again later.');
  }

  async analyze(user: AuthUser, body: { text: string; language?: LanguageCode; voiceId?: string; speed?: number }) {
    const ent = await this.plans.entitlements(user.id);
    const analysis = analyzeText(body.text, { selectedLanguage: body.language, speed: body.speed, maxChars: ent.plan.maxCharsPerGeneration });
    let multiplier = 1;
    if (body.voiceId) {
      const v = await this.prisma.voice.findUnique({ where: { id: body.voiceId }, include: { ttsProvider: true } });
      if (v) multiplier = this.registry.pricingFor(v.ttsProvider, this.registry.modelFor(v, v.ttsProvider)).creditMultiplier;
    }
    const credits = creditsFor(analysis.billableChars, multiplier);
    return {
      ...analysis,
      credits,
      creditsRemaining: ent.creditsRemaining,
      maxCharsPerGeneration: ent.plan.maxCharsPerGeneration,
      exceedsCredits: credits > ent.creditsRemaining,
    };
  }

  private async assertCanGenerate(user: AuthUser) {
    if (this.env.REQUIRE_EMAIL_VERIFICATION && !user.emailVerified) throw Errors.emailNotVerified();
  }

  async create(user: AuthUser, input: CreateTtsJobInput): Promise<TtsJobDto> {
    await this.assertCanGenerate(user);
    if (input.idempotencyKey) {
      const existing = await this.prisma.ttsJob.findUnique({ where: { userId_idempotencyKey: { userId: user.id, idempotencyKey: input.idempotencyKey } } });
      if (existing) return this.toDto(existing);
    }
    if (input.projectId) {
      const p = await this.prisma.project.findFirst({ where: { id: input.projectId, userId: user.id }, select: { id: true } });
      if (!p) throw Errors.notFound('Project');
    }
    const ent = await this.plans.entitlements(user.id);
    const script = this.pipeline.buildScript(input);
    const { voice, provider, model } = await this.resolveVoice(input.voiceId, input.language, script.billableChars);
    if (!canUseVoiceTier(ent.plan, voice.tier as VoiceTier)) throw Errors.planRequired('This voice', voice.tier === 'premium' ? 'BUSINESS' : 'PRO');
    if (!script.words.length) throw Errors.validation({ text: 'Text is empty' }, 'Text is empty');
    if (script.billableChars > ent.plan.maxCharsPerGeneration) {
      throw Errors.quota('TEXT_TOO_LONG', `Your plan allows ${ent.plan.maxCharsPerGeneration} characters per generation`, {
        limit: ent.plan.maxCharsPerGeneration,
        length: script.billableChars,
      });
    }
    this.plans.assertDailyLimit(ent);
    const pricing = this.registry.pricingFor(provider, model);
    const credits = creditsFor(script.billableChars, pricing.creditMultiplier);
    await this.plans.reserveCredits(user.id, credits);

    let job: TtsJob;
    try {
      job = await this.prisma.ttsJob.create({
        data: {
          userId: user.id,
          projectId: input.projectId,
          voiceId: voice.id,
          provider: provider.id,
          model,
          language: input.language,
          text: input.text,
          spokenText: script.spokenText,
          settings: input.settings,
          dictionary: input.dictionary,
          expandAbbreviations: input.expandAbbreviations,
          billableChars: script.billableChars,
          credits,
          creditsPeriodStart: ent.periodStart,
          idempotencyKey: input.idempotencyKey,
        },
      });
    } catch (e) {
      await this.plans.releaseCredits(user.id, ent.periodStart, credits);
      throw e;
    }
    await this.queue.add('synthesize', { jobId: job.id }, { ...DEFAULT_JOB_OPTIONS, jobId: job.id, priority: queuePriority(ent.plan.priority) });
    return this.toDto(job);
  }

  /** Short synchronous preview (≤ 300 chars) of a fragment with the chosen voice and settings. */
  async preview(user: AuthUser, input: z.infer<typeof previewTtsSchema>) {
    await this.assertCanGenerate(user);
    const ent = await this.plans.entitlements(user.id);
    const script = this.pipeline.buildScript(input);
    const { voice, provider, model } = await this.resolveVoice(input.voiceId, input.language, script.billableChars);
    if (!canUseVoiceTier(ent.plan, voice.tier as VoiceTier)) throw Errors.planRequired('This voice', voice.tier === 'premium' ? 'BUSINESS' : 'PRO');
    const pricing = this.registry.pricingFor(provider, model);
    const credits = creditsFor(script.billableChars, pricing.creditMultiplier);
    await this.plans.reserveCredits(user.id, credits);
    const job = await this.prisma.ttsJob.create({
      data: {
        userId: user.id,
        voiceId: voice.id,
        provider: provider.id,
        model,
        language: input.language,
        text: input.text,
        spokenText: script.spokenText,
        settings: input.settings,
        dictionary: input.dictionary,
        isPreview: true,
        status: 'PROCESSING',
        billableChars: script.billableChars,
        credits,
        creditsPeriodStart: ent.periodStart,
        startedAt: new Date(),
      },
    });
    try {
      const out = await this.pipeline.run({
        text: input.text,
        language: input.language,
        provider: provider.id,
        voice: { providerVoiceId: voice.providerVoiceId, model, locale: voice.locale, gender: voice.gender },
        settings: input.settings,
        dictionary: input.dictionary,
        expandAbbreviations: input.expandAbbreviations,
      });
      const key = `users/${user.id}/tts/${job.id}.mp3`;
      try {
        await this.storage.putFile(key, out.audioPath, 'audio/mpeg');
      } finally {
        await fs.rm(out.workDir, { recursive: true, force: true });
      }
      const costUsd = (out.billableChars * pricing.usdPerMillionChars) / 1e6;
      const done = await this.prisma.ttsJob.update({
        where: { id: job.id },
        data: {
          status: 'COMPLETED',
          progress: 100,
          audioKey: key,
          durationSec: out.durationSec,
          wordTimings: out.words as unknown as object,
          alignmentSource: out.alignmentSource,
          costUsd,
          creditsCharged: credits,
          completedAt: new Date(),
        },
      });
      await this.plans.commitCredits(user.id, ent.periodStart, credits, credits, costUsd, false);
      await this.budget.afterSpend(provider.id);
      return this.toDto(done, true);
    } catch (e) {
      await this.plans.releaseCredits(user.id, ent.periodStart, credits);
      await this.prisma.ttsJob.update({
        where: { id: job.id },
        data: { status: 'FAILED', errorCode: (e as { code?: string }).code ?? 'PREVIEW_FAILED', errorMessage: (e as Error).message.slice(0, 500) },
      });
      throw Errors.unavailable('PREVIEW_FAILED', 'Could not generate the preview. Please try again.');
    }
  }

  async get(user: AuthUser, id: string, includeWords: boolean): Promise<TtsJobDto> {
    const job = await this.prisma.ttsJob.findFirst({ where: { id, userId: user.id } });
    if (!job) throw Errors.notFound('Generation');
    return this.toDto(job, includeWords);
  }

  async list(user: AuthUser, opts: { cursor?: string; limit?: number; projectId?: string }) {
    const limit = Math.min(50, Math.max(1, opts.limit ?? 20));
    const jobs = await this.prisma.ttsJob.findMany({
      where: { userId: user.id, isPreview: false, ...(opts.projectId ? { projectId: opts.projectId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
    });
    const items = await Promise.all(jobs.slice(0, limit).map((j) => this.toDto(j)));
    return { items, nextCursor: jobs.length > limit ? jobs[limit - 1]!.id : null };
  }

  async retry(user: AuthUser, id: string): Promise<TtsJobDto> {
    await this.assertCanGenerate(user);
    const job = await this.prisma.ttsJob.findFirst({ where: { id, userId: user.id } });
    if (!job) throw Errors.notFound('Generation');
    if (job.status !== 'FAILED' && job.status !== 'CANCELED') throw Errors.conflict('NOT_RETRYABLE', 'Only failed generations can be retried');
    const ent = await this.plans.entitlements(user.id);
    await this.plans.reserveCredits(user.id, job.credits);
    const updated = await this.prisma.ttsJob.update({
      where: { id },
      data: { status: 'QUEUED', progress: 0, errorCode: null, errorMessage: null, creditsPeriodStart: ent.periodStart },
    });
    const existing = await this.queue.getJob(id);
    if (existing) await existing.remove().catch(() => undefined);
    await this.queue.add('synthesize', { jobId: id }, { ...DEFAULT_JOB_OPTIONS, jobId: id, priority: queuePriority(ent.plan.priority) });
    return this.toDto(updated);
  }

  async cancel(user: AuthUser, id: string): Promise<TtsJobDto> {
    const job = await this.prisma.ttsJob.findFirst({ where: { id, userId: user.id } });
    if (!job) throw Errors.notFound('Generation');
    if (job.status !== 'QUEUED') throw Errors.conflict('NOT_CANCELABLE', 'Only queued generations can be canceled');
    const res = await this.prisma.ttsJob.updateMany({ where: { id, status: 'QUEUED' }, data: { status: 'CANCELED' } });
    if (res.count) {
      const q = await this.queue.getJob(id);
      await q?.remove().catch(() => undefined);
      await this.plans.releaseCredits(user.id, job.creditsPeriodStart, job.credits);
    }
    return this.toDto((await this.prisma.ttsJob.findUniqueOrThrow({ where: { id } })) as TtsJob);
  }

  /** Delete a generation and its audio (GDPR – user controlled deletion). */
  async remove(user: AuthUser, id: string): Promise<void> {
    const job = await this.prisma.ttsJob.findFirst({ where: { id, userId: user.id } });
    if (!job) throw Errors.notFound('Generation');
    if (job.status === 'PROCESSING') throw Errors.conflict('JOB_RUNNING', 'Wait until the generation finishes');
    await this.storage.delete(job.audioKey);
    await this.prisma.ttsJob.delete({ where: { id } });
  }
}

export type { PronunciationEntry, VoiceSettings };
