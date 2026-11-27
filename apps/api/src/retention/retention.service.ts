import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { promises as fs } from 'node:fs';
import { join, resolve } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { AuditService } from '../audit/audit.service';

/**
 * Data retention (GDPR storage limitation): generated audio and exported videos are deleted
 * after the plan's retention period; expired tokens, temporary uploads and abandoned
 * unverified accounts are purged. Runs in the worker process.
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  @Cron('17 3 * * *')
  async nightly(): Promise<void> {
    try {
      const r = await this.run();
      this.logger.log(`Retention: ${JSON.stringify(r)}`);
    } catch (e) {
      this.logger.error(`Retention failed: ${(e as Error).message}`);
    }
  }

  async run(now = new Date()) {
    const plans = await this.prisma.plan.findMany();
    let audio = 0;
    let videos = 0;
    for (const plan of plans) {
      const cutoff = new Date(now.getTime() - plan.retentionDays * 86400_000);
      const jobs = await this.prisma.ttsJob.findMany({
        where: { user: { planCode: plan.code }, createdAt: { lt: cutoff }, audioKey: { not: null }, expiredAt: null },
        select: { id: true, audioKey: true },
        take: 5000,
      });
      for (const j of jobs) {
        await this.storage.delete(j.audioKey);
        await this.prisma.ttsJob.update({ where: { id: j.id }, data: { audioKey: null, expiredAt: now } });
        audio++;
      }
      const renders = await this.prisma.renderJob.findMany({
        where: { user: { planCode: plan.code }, createdAt: { lt: cutoff }, outputKey: { not: null }, expiredAt: null },
        take: 5000,
      });
      for (const r of renders) {
        await this.storage.delete(r.outputKey);
        await this.storage.delete(r.thumbnailKey);
        for (const k of Object.values((r.subtitleKeys ?? {}) as Record<string, string>)) await this.storage.delete(k);
        await this.prisma.renderJob.update({ where: { id: r.id }, data: { outputKey: null, thumbnailKey: null, subtitleKeys: {}, expiredAt: now } });
        videos++;
      }
    }
    // Previews are throw-away: keep 2 days.
    const previews = await this.prisma.ttsJob.findMany({ where: { isPreview: true, createdAt: { lt: new Date(now.getTime() - 2 * 86400_000) } }, select: { id: true, audioKey: true } });
    for (const p of previews) await this.storage.delete(p.audioKey);
    await this.prisma.ttsJob.deleteMany({ where: { id: { in: previews.map((p) => p.id) } } });

    const tokens = await this.prisma.refreshToken.deleteMany({ where: { OR: [{ expiresAt: { lt: now } }, { revokedAt: { lt: new Date(now.getTime() - 7 * 86400_000) } }] } });
    const otts = await this.prisma.oneTimeToken.deleteMany({ where: { expiresAt: { lt: now } } });
    const errors = await this.prisma.errorEvent.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 90 * 86400_000) } } });

    // Unverified e-mail accounts that never generated anything for 30 days.
    const stale = await this.prisma.user.findMany({
      where: { emailVerifiedAt: null, createdAt: { lt: new Date(now.getTime() - 30 * 86400_000) }, ttsJobs: { none: {} }, role: 'USER' },
      select: { id: true },
      take: 1000,
    });
    for (const u of stale) {
      await this.storage.deletePrefix(`users/${u.id}/`);
      await this.prisma.user.delete({ where: { id: u.id } });
    }
    if (stale.length) await this.audit.log(null, { action: 'retention.delete_unverified', targetType: 'User', metadata: { count: stale.length } });

    const tmp = await this.cleanTmp(now);
    return { audio, videos, previews: previews.length, refreshTokens: tokens.count, oneTimeTokens: otts.count, errors: errors.count, unverifiedUsers: stale.length, tmpFiles: tmp };
  }

  private async cleanTmp(now: Date): Promise<number> {
    const dir = resolve(process.env.RENDER_TMP_DIR ?? './tmp', 'uploads');
    let n = 0;
    try {
      for (const f of await fs.readdir(dir)) {
        const p = join(dir, f);
        const st = await fs.stat(p);
        if (now.getTime() - st.mtimeMs > 86400_000) {
          await fs.rm(p, { force: true, recursive: true });
          n++;
        }
      }
    } catch {
      /* directory may not exist */
    }
    return n;
  }
}
