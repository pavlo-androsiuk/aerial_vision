import { Injectable } from '@nestjs/common';
import { createProjectSchema, defaultComposition, updateProjectSchema, videoCompositionSchema, voiceSettingsSchema } from '@vox/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { StorageService } from '../storage/storage.service';
import { AuthUser } from '../common/decorators';
import { Errors } from '../common/errors';
import type { Project } from '../generated/prisma/client';

export interface ProjectDto {
  id: string;
  title: string;
  language: string;
  text: string;
  voiceId: string | null;
  settings: unknown;
  dictionary: unknown;
  composition: unknown;
  version: number;
  lastTtsJobId: string | null;
  thumbnailUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly storage: StorageService,
  ) {}

  async toDto(p: Project): Promise<ProjectDto> {
    return {
      id: p.id,
      title: p.title,
      language: p.language,
      text: p.text,
      voiceId: p.voiceId,
      settings: p.settings,
      dictionary: p.dictionary,
      // Older rows are upgraded on read so clients always get a complete composition.
      composition: videoCompositionSchema.parse(p.composition ?? {}),
      version: p.version,
      lastTtsJobId: p.lastTtsJobId,
      thumbnailUrl: p.thumbnailKey ? await this.storage.signedUrl(p.thumbnailKey) : null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  async list(user: AuthUser, opts: { cursor?: string; limit?: number; q?: string }) {
    const ent = await this.plans.entitlements(user.id);
    const limit = Math.min(50, opts.limit ?? 20);
    const rows = await this.prisma.project.findMany({
      where: { userId: user.id, ...(opts.q ? { title: { contains: opts.q, mode: 'insensitive' } } : {}) },
      orderBy: { updatedAt: 'desc' },
      take: limit + 1,
      ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
    });
    const items = await Promise.all(rows.slice(0, limit).map((r) => this.toDto(r)));
    return { items, nextCursor: rows.length > limit ? rows[limit - 1]!.id : null, historyEnabled: ent.plan.projectHistory };
  }

  async get(user: AuthUser, id: string): Promise<ProjectDto> {
    return this.toDto(await this.owned(user, id));
  }

  async owned(user: AuthUser, id: string): Promise<Project> {
    const p = await this.prisma.project.findFirst({ where: { id, userId: user.id } });
    if (!p) throw Errors.notFound('Project');
    return p;
  }

  async create(user: AuthUser, input: z.infer<typeof createProjectSchema>): Promise<ProjectDto> {
    const ent = await this.plans.entitlements(user.id);
    if (ent.plan.maxProjects !== null) {
      const count = await this.prisma.project.count({ where: { userId: user.id } });
      if (count >= ent.plan.maxProjects) {
        throw Errors.quota('PROJECT_LIMIT', `Your plan allows ${ent.plan.maxProjects} saved projects. Delete one or upgrade.`, { limit: ent.plan.maxProjects });
      }
    }
    const p = await this.prisma.project.create({
      data: {
        userId: user.id,
        title: input.title,
        language: input.language ?? 'pl',
        text: input.text ?? '',
        voiceId: input.voiceId,
        settings: voiceSettingsSchema.parse({}),
        dictionary: [],
        composition: defaultComposition(),
      },
    });
    return this.toDto(p);
  }

  /** Autosave target. Uses optimistic concurrency so two devices cannot silently overwrite each other. */
  async update(user: AuthUser, id: string, input: z.infer<typeof updateProjectSchema>): Promise<ProjectDto> {
    const current = await this.owned(user, id);
    if (input.baseVersion !== undefined && input.baseVersion !== current.version) {
      throw Errors.conflict('VERSION_CONFLICT', 'Project was changed on another device');
    }
    if (input.composition) await this.assertCompositionAssets(user, input.composition);
    const res = await this.prisma.project.updateMany({
      where: { id, userId: user.id, version: current.version },
      data: {
        title: input.title,
        text: input.text,
        language: input.language,
        voiceId: input.voiceId,
        settings: input.settings ? { ...(current.settings as object), ...input.settings } : undefined,
        dictionary: input.dictionary,
        composition: input.composition,
        version: { increment: 1 },
      },
    });
    if (res.count === 0) throw Errors.conflict('VERSION_CONFLICT', 'Project was changed on another device');
    return this.get(user, id);
  }

  /** Every media id referenced by a composition must belong to the user (or the shared library). */
  private async assertCompositionAssets(user: AuthUser, c: z.infer<typeof videoCompositionSchema>) {
    const ids = [c.background.mediaId, c.music?.mediaId, c.logo?.mediaId].filter((x): x is string => !!x);
    if (ids.length) {
      const found = await this.prisma.mediaAsset.findMany({ where: { id: { in: ids }, OR: [{ userId: user.id }, { isLibrary: true }] }, select: { id: true } });
      if (found.length !== new Set(ids).size) throw Errors.forbidden('Media does not belong to you');
    }
    if (c.background.libraryId) {
      const bg = await this.prisma.backgroundItem.findFirst({ where: { id: c.background.libraryId, enabled: true } });
      if (!bg) throw Errors.notFound('Background');
    }
    if (c.voice.ttsJobId) {
      const j = await this.prisma.ttsJob.findFirst({ where: { id: c.voice.ttsJobId, userId: user.id }, select: { id: true } });
      if (!j) throw Errors.notFound('Generation');
    }
  }

  async duplicate(user: AuthUser, id: string): Promise<ProjectDto> {
    const p = await this.owned(user, id);
    const copy = await this.create(user, { title: `${p.title} (copy)`.slice(0, 120), language: p.language as 'pl', text: p.text, voiceId: p.voiceId ?? undefined });
    await this.prisma.project.update({
      where: { id: copy.id },
      data: { settings: p.settings as object, dictionary: p.dictionary as object, composition: p.composition as object, lastTtsJobId: p.lastTtsJobId },
    });
    return this.get(user, copy.id);
  }

  async remove(user: AuthUser, id: string): Promise<void> {
    const p = await this.owned(user, id);
    const renders = await this.prisma.renderJob.findMany({ where: { projectId: p.id } });
    for (const r of renders) {
      await this.storage.delete(r.outputKey);
      await this.storage.delete(r.thumbnailKey);
      for (const k of Object.values((r.subtitleKeys ?? {}) as Record<string, string>)) await this.storage.delete(k);
    }
    await this.storage.delete(p.thumbnailKey);
    await this.prisma.project.delete({ where: { id: p.id } });
  }
}
