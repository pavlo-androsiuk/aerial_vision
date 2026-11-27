import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { adminEvaluationSchema, adminRatingSchema } from '@vox/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { AuditService } from '../audit/audit.service';
import { ProviderRegistry } from '../tts/provider-registry.service';
import { AuthUser } from '../common/decorators';
import { Errors } from '../common/errors';
import { QUEUES } from '../queue/queues';

/**
 * Voice quality comparison. An admin picks a language, a benchmark text (numbers, names,
 * diacritics…) and several voices – possibly from different providers/models. Each sample is
 * generated, transcribed back with speech-to-text (word error rate = intelligibility proxy),
 * timed and priced; admins then listen blind and rate 1–5. The leaderboard per language tells
 * which provider/model/voice to enable and prioritise.
 */
@Injectable()
export class EvaluationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly registry: ProviderRegistry,
    @InjectQueue(QUEUES.evaluation) private readonly queue: Queue,
  ) {}

  async create(actor: AuthUser, input: z.infer<typeof adminEvaluationSchema>, ip?: string) {
    const voices = await this.prisma.voice.findMany({ where: { id: { in: input.voiceIds } }, include: { ttsProvider: true } });
    if (voices.length !== input.voiceIds.length) throw Errors.notFound('Voice');
    if (voices.some((v) => v.language !== input.language)) throw Errors.validation({ voiceIds: 'All voices must match the language' });
    const evaluation = await this.prisma.voiceEvaluation.create({
      data: {
        createdById: actor.id,
        language: input.language,
        text: input.text,
        samples: { create: voices.map((v) => ({ voiceId: v.id, provider: v.provider, model: this.registry.modelFor(v, v.ttsProvider) })) },
      },
      include: { samples: true },
    });
    for (const s of evaluation.samples) await this.queue.add('sample', { sampleId: s.id }, { jobId: s.id, attempts: 2, backoff: { type: 'exponential', delay: 5000 } });
    await this.audit.log(actor, { action: 'admin.evaluation.create', targetType: 'VoiceEvaluation', targetId: evaluation.id, metadata: { language: input.language, voices: input.voiceIds.length }, ip });
    return this.get(evaluation.id);
  }

  async list() {
    return this.prisma.voiceEvaluation.findMany({ orderBy: { createdAt: 'desc' }, take: 50, include: { _count: { select: { samples: true } } } });
  }

  async get(id: string) {
    const e = await this.prisma.voiceEvaluation.findUnique({ where: { id }, include: { samples: { orderBy: { createdAt: 'asc' } } } });
    if (!e) throw Errors.notFound('Evaluation');
    const voices = new Map((await this.prisma.voice.findMany({ where: { id: { in: e.samples.map((s) => s.voiceId) } } })).map((v) => [v.id, v]));
    return {
      ...e,
      samples: await Promise.all(
        e.samples.map(async (s) => ({
          ...s,
          voiceName: voices.get(s.voiceId)?.name ?? '(deleted)',
          locale: voices.get(s.voiceId)?.locale,
          audioUrl: s.audioKey ? await this.storage.signedUrl(s.audioKey) : null,
        })),
      ),
    };
  }

  async rate(actor: AuthUser, sampleId: string, input: z.infer<typeof adminRatingSchema>) {
    const s = await this.prisma.evaluationSample.findUnique({ where: { id: sampleId } });
    if (!s) throw Errors.notFound('Sample');
    const ratings = ((s.ratings ?? []) as { userId: string; score: number; notes?: string }[]).filter((r) => r.userId !== actor.id);
    ratings.push({ userId: actor.id, score: input.score, notes: input.notes });
    const avg = ratings.reduce((a, r) => a + r.score, 0) / ratings.length;
    await this.prisma.evaluationSample.update({ where: { id: sampleId }, data: { ratings, avgScore: Math.round(avg * 100) / 100 } });
    // Voice quality score = mean of all its rated samples
    const all = await this.prisma.evaluationSample.aggregate({ where: { voiceId: s.voiceId, avgScore: { not: null } }, _avg: { avgScore: true } });
    await this.prisma.voice.update({ where: { id: s.voiceId }, data: { qualityScore: all._avg.avgScore } }).catch(() => undefined);
    return { avgScore: avg };
  }

  /** Per-language ranking of provider/model/voice combinations. */
  async leaderboard(language: string) {
    const rows = await this.prisma.evaluationSample.findMany({ where: { status: 'COMPLETED', evaluation: { language } } });
    const voices = new Map((await this.prisma.voice.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.voiceId))] } } })).map((v) => [v.id, v]));
    const groups = new Map<string, typeof rows>();
    for (const r of rows) {
      const k = `${r.voiceId}|${r.model}`;
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    const avg = (xs: (number | null)[]) => {
      const v = xs.filter((x): x is number => x !== null);
      return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 1000) / 1000 : null;
    };
    return [...groups.entries()]
      .map(([k, rs]) => {
        const [voiceId, model] = k.split('|');
        const v = voices.get(voiceId!);
        return {
          voiceId,
          voiceName: v?.name ?? '(deleted)',
          locale: v?.locale,
          gender: v?.gender,
          profile: v?.profile,
          provider: rs[0]!.provider,
          model,
          samples: rs.length,
          avgScore: avg(rs.map((r) => r.avgScore)),
          avgWer: avg(rs.map((r) => r.wer)),
          avgLatencyMs: avg(rs.map((r) => r.latencyMs)),
          exactTimestamps: rs.every((r) => r.alignmentSource === 'PROVIDER'),
          costPerMillionUsd: avg(rs.map((r) => (r.costUsd && r.durationSec ? r.costUsd : null))),
        };
      })
      .sort((a, b) => (b.avgScore ?? 0) - (a.avgScore ?? 0) || (a.avgWer ?? 1) - (b.avgWer ?? 1));
  }
}
