import { Injectable } from '@nestjs/common';
import { adminBackgroundSchema, adminCaptionPresetSchema, CAPTION_PRESETS, captionStyleSchema } from '@vox/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { MediaService } from '../media/media.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/decorators';
import { Errors } from '../common/errors';

/** Background library and caption style management for administrators. */
@Injectable()
export class AdminContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
  ) {}

  async backgrounds() {
    const rows = await this.prisma.backgroundItem.findMany({ include: { media: true }, orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }] });
    return Promise.all(
      rows.map(async (b) => ({
        ...b,
        media: { kind: b.media.kind, width: b.media.width, height: b.media.height, durationSec: b.media.durationSec, sizeBytes: b.media.sizeBytes },
        thumbnailUrl: b.media.thumbnailKey ? await this.storage.signedUrl(b.media.thumbnailKey) : null,
        url: await this.storage.signedUrl(b.media.storageKey),
      })),
    );
  }

  async addBackground(actor: AuthUser, file: { path: string; originalname: string; size: number } | undefined, input: z.infer<typeof adminBackgroundSchema>, ip?: string) {
    if (!file) throw Errors.validation({ file: 'File is required' });
    const isVideo = /\.(mp4|mov|webm|m4v)$/i.test(file.originalname);
    const asset = await this.media.ingest(file, isVideo ? 'VIDEO' : 'IMAGE', { userId: null, isLibrary: true, maxBytes: 300 * 1024 * 1024 });
    const item = await this.prisma.backgroundItem.create({ data: { ...input, mediaId: asset.id } });
    await this.audit.log(actor, { action: 'admin.background.create', targetType: 'BackgroundItem', targetId: item.id, metadata: { name: item.name }, ip });
    return item;
  }

  async updateBackground(actor: AuthUser, id: string, input: Partial<z.infer<typeof adminBackgroundSchema>> & { sortOrder?: number }, ip?: string) {
    const item = await this.prisma.backgroundItem.update({ where: { id }, data: input }).catch(() => null);
    if (!item) throw Errors.notFound('Background');
    await this.audit.log(actor, { action: 'admin.background.update', targetType: 'BackgroundItem', targetId: id, metadata: input, ip });
    return item;
  }

  async deleteBackground(actor: AuthUser, id: string, ip?: string) {
    const item = await this.prisma.backgroundItem.findUnique({ where: { id }, include: { media: true } });
    if (!item) throw Errors.notFound('Background');
    await this.storage.delete(item.media.storageKey);
    await this.storage.delete(item.media.thumbnailKey);
    await this.prisma.mediaAsset.delete({ where: { id: item.mediaId } });
    await this.audit.log(actor, { action: 'admin.background.delete', targetType: 'BackgroundItem', targetId: id, metadata: { name: item.name }, ip });
  }

  captionPresets() {
    return this.prisma.captionPreset.findMany({ orderBy: { sortOrder: 'asc' } });
  }

  async upsertCaptionPreset(actor: AuthUser, id: string, input: z.infer<typeof adminCaptionPresetSchema>, ip?: string) {
    if (!/^[a-z0-9-]{2,40}$/.test(id)) throw Errors.validation({ id: 'Use lowercase letters, digits and dashes' });
    // Validate the full style so a broken preset can never reach the renderer.
    const base = (await this.prisma.captionPreset.findUnique({ where: { id } }))?.style ?? CAPTION_PRESETS[0]!.style;
    const style = captionStyleSchema.parse({ ...(base as object), ...input.style });
    const row = await this.prisma.captionPreset.upsert({
      where: { id },
      create: { id, name: input.name, description: input.description, tier: input.tier, enabled: input.enabled, style, sortOrder: 100 },
      update: { name: input.name, description: input.description, tier: input.tier, enabled: input.enabled, style },
    });
    await this.audit.log(actor, { action: 'admin.caption_style.upsert', targetType: 'CaptionPreset', targetId: id, metadata: { name: input.name, tier: input.tier, enabled: input.enabled }, ip });
    return row;
  }

  async deleteCaptionPreset(actor: AuthUser, id: string, ip?: string) {
    const row = await this.prisma.captionPreset.findUnique({ where: { id } });
    if (!row) throw Errors.notFound('Caption style');
    if (row.builtIn) throw Errors.forbidden('Built-in styles can be disabled but not deleted');
    await this.prisma.captionPreset.delete({ where: { id } });
    await this.audit.log(actor, { action: 'admin.caption_style.delete', targetType: 'CaptionPreset', targetId: id, ip });
  }
}
