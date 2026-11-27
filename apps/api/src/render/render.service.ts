import { Inject, Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { CAPTION_PRESETS, createRenderSchema, dimensionsFor, videoCompositionSchema } from '@vox/shared';
import { z } from 'zod';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { StorageService } from '../storage/storage.service';
import { AuthUser } from '../common/decorators';
import { Errors } from '../common/errors';
import { DEFAULT_JOB_OPTIONS, QUEUES, queuePriority } from '../queue/queues';
import type { RenderJob } from '../generated/prisma/client';

export interface RenderDto {
  id: string;
  projectId: string;
  status: string;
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

@Injectable()
export class RenderService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly storage: StorageService,
    @InjectQueue(QUEUES.render) private readonly queue: Queue,
  ) {}

  async toDto(r: RenderJob): Promise<RenderDto> {
    const ready = r.status === 'COMPLETED' && r.outputKey && !r.expiredAt;
    const subs: Record<string, string> = {};
    if (ready) for (const [k, v] of Object.entries((r.subtitleKeys ?? {}) as Record<string, string>)) subs[k] = await this.storage.signedUrl(v, { downloadName: `vox-${r.id}.${k}` });
    return {
      id: r.id,
      projectId: r.projectId,
      status: r.status,
      progress: r.progress,
      quality: r.quality,
      fps: r.fps,
      aspectRatio: r.aspectRatio,
      width: r.width,
      height: r.height,
      watermark: r.watermark,
      durationSec: r.durationSec,
      sizeBytes: r.sizeBytes,
      url: ready ? await this.storage.signedUrl(r.outputKey!) : null,
      downloadUrl: ready ? await this.storage.signedUrl(r.outputKey!, { downloadName: `vox-studio-${r.id}.mp4` }) : null,
      thumbnailUrl: r.thumbnailKey && !r.expiredAt ? await this.storage.signedUrl(r.thumbnailKey) : null,
      subtitles: subs,
      notices: (r.notices ?? []) as string[],
      errorCode: r.errorCode,
      errorMessage: r.errorMessage,
      createdAt: r.createdAt.toISOString(),
      completedAt: r.completedAt?.toISOString() ?? null,
      expired: !!r.expiredAt,
    };
  }

  async create(user: AuthUser, input: z.infer<typeof createRenderSchema>): Promise<RenderDto> {
    if (this.env.REQUIRE_EMAIL_VERIFICATION && !user.emailVerified) throw Errors.emailNotVerified();
    if (input.idempotencyKey) {
      const existing = await this.prisma.renderJob.findUnique({ where: { userId_idempotencyKey: { userId: user.id, idempotencyKey: input.idempotencyKey } } });
      if (existing) return this.toDto(existing);
    }
    const project = await this.prisma.project.findFirst({ where: { id: input.projectId, userId: user.id } });
    if (!project) throw Errors.notFound('Project');
    const composition = videoCompositionSchema.parse(project.composition ?? {});
    const ttsJobId = composition.voice.ttsJobId ?? project.lastTtsJobId;
    if (!ttsJobId) throw Errors.validation({ voice: 'Generate the voice-over first' }, 'Generate the voice-over first');
    const tts = await this.prisma.ttsJob.findFirst({ where: { id: ttsJobId, userId: user.id } });
    if (!tts || tts.status !== 'COMPLETED' || !tts.audioKey || tts.expiredAt) {
      throw Errors.validation({ voice: 'The voice-over is not ready or has expired' }, 'The voice-over is not ready or has expired');
    }

    const ent = await this.plans.entitlements(user.id);
    const notices: string[] = [];
    const shortEdge = input.quality === '1080p' ? 1080 : 720;
    if (shortEdge > ent.plan.maxExportShortEdge) throw Errors.planRequired('1080p export');
    let fps: 30 | 60 = input.fps;
    if (fps === 60) {
      if (!ent.plan.allow60fps) throw Errors.planRequired('60 FPS export', 'BUSINESS');
      if (composition.background.type === 'video' && composition.background.mediaId) {
        const media = await this.prisma.mediaAsset.findUnique({ where: { id: composition.background.mediaId } });
        if (media?.fps && media.fps < 50) {
          fps = 30;
          notices.push('FPS_REDUCED_SOURCE');
        }
      }
    }
    const preset = (await this.prisma.captionPreset.findUnique({ where: { id: composition.captions.presetId } })) ?? CAPTION_PRESETS.find((p) => p.id === composition.captions.presetId);
    if (composition.captions.enabled && preset && preset.tier === 'pro' && !ent.plan.allCaptionStyles) throw Errors.planRequired(`Caption style "${preset.name}"`);
    if ((composition.background.type === 'image' || composition.background.type === 'video') && !ent.plan.customBackgrounds) {
      throw Errors.planRequired('Custom backgrounds');
    }
    if (input.includeSubtitleFiles && !ent.plan.extraExports) throw Errors.planRequired('Subtitle file export', 'BUSINESS');

    const duration = composition.voice.delaySec + (tts.durationSec ?? 0) + composition.padEndSec;
    if (ent.renderSecondsUsed + duration > ent.renderSecondsLimit) {
      throw Errors.quota('RENDER_QUOTA_EXCEEDED', 'Monthly video export time used up', {
        remainingSec: Math.max(0, ent.renderSecondsLimit - ent.renderSecondsUsed),
        requiredSec: Math.ceil(duration),
      });
    }
    const dims = dimensionsFor(composition.aspectRatio, shortEdge);
    const render = await this.prisma.renderJob.create({
      data: {
        userId: user.id,
        projectId: project.id,
        ttsJobId: tts.id,
        quality: input.quality,
        fps,
        aspectRatio: composition.aspectRatio,
        width: dims.width,
        height: dims.height,
        watermark: ent.plan.watermark,
        includeSubtitleFiles: input.includeSubtitleFiles,
        composition: { ...composition, voice: { ...composition.voice, ttsJobId: tts.id } },
        notices,
        idempotencyKey: input.idempotencyKey,
      },
    });
    await this.queue.add('render', { renderId: render.id }, { ...DEFAULT_JOB_OPTIONS, attempts: 2, jobId: render.id, priority: queuePriority(ent.plan.priority) });
    return this.toDto(render);
  }

  async get(user: AuthUser, id: string): Promise<RenderDto> {
    const r = await this.prisma.renderJob.findFirst({ where: { id, userId: user.id } });
    if (!r) throw Errors.notFound('Export');
    return this.toDto(r);
  }

  async list(user: AuthUser, projectId?: string) {
    const rows = await this.prisma.renderJob.findMany({
      where: { userId: user.id, ...(projectId ? { projectId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return Promise.all(rows.map((r) => this.toDto(r)));
  }

  async cancel(user: AuthUser, id: string): Promise<RenderDto> {
    const r = await this.prisma.renderJob.findFirst({ where: { id, userId: user.id } });
    if (!r) throw Errors.notFound('Export');
    if (r.status !== 'QUEUED') throw Errors.conflict('NOT_CANCELABLE', 'Only queued exports can be canceled');
    await this.prisma.renderJob.updateMany({ where: { id, status: 'QUEUED' }, data: { status: 'CANCELED' } });
    await (await this.queue.getJob(id))?.remove().catch(() => undefined);
    return this.get(user, id);
  }

  async retry(user: AuthUser, id: string): Promise<RenderDto> {
    const r = await this.prisma.renderJob.findFirst({ where: { id, userId: user.id } });
    if (!r) throw Errors.notFound('Export');
    if (r.status !== 'FAILED' && r.status !== 'CANCELED') throw Errors.conflict('NOT_RETRYABLE', 'Only failed exports can be retried');
    const ent = await this.plans.entitlements(user.id);
    await this.prisma.renderJob.update({ where: { id }, data: { status: 'QUEUED', progress: 0, errorCode: null, errorMessage: null } });
    await (await this.queue.getJob(id))?.remove().catch(() => undefined);
    await this.queue.add('render', { renderId: id }, { ...DEFAULT_JOB_OPTIONS, attempts: 2, jobId: id, priority: queuePriority(ent.plan.priority) });
    return this.get(user, id);
  }

  async remove(user: AuthUser, id: string): Promise<void> {
    const r = await this.prisma.renderJob.findFirst({ where: { id, userId: user.id } });
    if (!r) throw Errors.notFound('Export');
    if (r.status === 'PROCESSING') throw Errors.conflict('JOB_RUNNING', 'Wait until the export finishes');
    await this.storage.delete(r.outputKey);
    await this.storage.delete(r.thumbnailKey);
    for (const k of Object.values((r.subtitleKeys ?? {}) as Record<string, string>)) await this.storage.delete(k);
    await this.prisma.renderJob.delete({ where: { id } });
  }
}
