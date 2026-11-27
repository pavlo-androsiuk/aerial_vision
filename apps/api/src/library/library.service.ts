import { Injectable } from '@nestjs/common';
import { CAPTION_PRESETS, captionStyleSchema, resolveCaptionStyle } from '@vox/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { StorageService } from '../storage/storage.service';
import { AuthUser } from '../common/decorators';

@Injectable()
export class LibraryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly storage: StorageService,
  ) {}

  async backgrounds(user: AuthUser) {
    const ent = await this.plans.entitlements(user.id);
    const rows = await this.prisma.backgroundItem.findMany({ where: { enabled: true }, include: { media: true }, orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }] });
    return Promise.all(
      rows.map(async (b) => ({
        id: b.id,
        name: b.name,
        category: b.category,
        tier: b.tier,
        locked: b.tier === 'pro' && !ent.plan.customBackgrounds,
        kind: b.media.kind,
        durationSec: b.media.durationSec,
        width: b.media.width,
        height: b.media.height,
        url: await this.storage.signedUrl(b.media.storageKey),
        thumbnailUrl: b.media.thumbnailKey ? await this.storage.signedUrl(b.media.thumbnailKey) : null,
      })),
    );
  }

  /** Caption presets as configured by administrators (falls back to built-ins). */
  async captionPresets(user: AuthUser) {
    const ent = await this.plans.entitlements(user.id);
    const rows = await this.prisma.captionPreset.findMany({ where: { enabled: true }, orderBy: { sortOrder: 'asc' } });
    const list = rows.length
      ? rows.map((r) => ({ id: r.id, name: r.name, description: r.description, tier: r.tier, style: resolveCaptionStyle(captionStyleSchema.parse({ ...CAPTION_PRESETS[0]!.style, ...(r.style as object) })) }))
      : CAPTION_PRESETS;
    return list.map((p) => ({ ...p, locked: p.tier === 'pro' && !ent.plan.allCaptionStyles }));
  }
}
