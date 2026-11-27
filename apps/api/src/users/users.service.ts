import { Injectable, Logger } from '@nestjs/common';
import { updateProfileSchema } from '@vox/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { StorageKeys, StorageService } from '../storage/storage.service';
import { MediaService } from '../media/media.service';
import { PasswordService } from '../auth/password.service';
import { AuditService } from '../audit/audit.service';
import { RevenueCatService } from '../billing/revenuecat.service';
import { AuthUser } from '../common/decorators';
import { Errors } from '../common/errors';
import { TERMS_VERSION } from '../auth/auth.service';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly storage: StorageService,
    private readonly media: MediaService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly revenueCat: RevenueCatService,
  ) {}

  async me(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { subscription: true, identities: { select: { provider: true } } } });
    const ent = await this.plans.entitlements(userId);
    return {
      id: u.id,
      email: u.email,
      emailVerified: !!u.emailVerifiedAt,
      displayName: u.displayName,
      username: u.username,
      avatarUrl: u.avatarKey ? await this.storage.signedUrl(u.avatarKey) : null,
      appLanguage: u.appLanguage,
      role: u.role,
      planCode: u.planCode,
      marketingConsent: u.marketingConsent,
      hasPassword: !!u.passwordHash,
      signInMethods: u.identities.map((i) => i.provider),
      createdAt: u.createdAt.toISOString(),
      subscription: u.subscription
        ? {
            planCode: u.subscription.planCode,
            status: u.subscription.status,
            store: u.subscription.store,
            productId: u.subscription.productId,
            currentPeriodEnd: u.subscription.currentPeriodEnd?.toISOString() ?? null,
            willRenew: u.subscription.willRenew,
          }
        : null,
      usage: {
        plan: ent.plan,
        creditLimit: ent.creditLimit,
        creditsUsed: ent.creditsUsed,
        creditsReserved: ent.creditsReserved,
        creditsRemaining: ent.creditsRemaining,
        generationsToday: ent.generationsToday,
        generationsThisPeriod: ent.generationsThisPeriod,
        renderSecondsUsed: Math.round(ent.renderSecondsUsed),
        renderSecondsLimit: ent.renderSecondsLimit,
        periodEnd: ent.periodEnd.toISOString(),
      },
    };
  }

  async update(user: AuthUser, input: z.infer<typeof updateProfileSchema>, ip?: string) {
    if (input.username) {
      const taken = await this.prisma.user.findFirst({ where: { username: input.username, NOT: { id: user.id } } });
      if (taken) throw Errors.conflict('USERNAME_TAKEN', 'This username is already taken');
    }
    const current = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { displayName: input.displayName, username: input.username, appLanguage: input.appLanguage, marketingConsent: input.marketingConsent },
    });
    if (input.marketingConsent !== undefined && input.marketingConsent !== current.marketingConsent) {
      await this.prisma.consentRecord.create({ data: { userId: user.id, type: 'MARKETING', granted: input.marketingConsent, version: TERMS_VERSION, ip } });
    }
    return this.me(user.id);
  }

  async setAvatar(user: AuthUser, file: { path: string; originalname: string; size: number } | undefined) {
    if (!file) throw Errors.validation({ file: 'File is required' }, 'File is required');
    const asset = await this.media.ingest(file, 'AVATAR', { userId: user.id, isLibrary: false, maxBytes: 8 * 1024 * 1024 });
    const ext = asset.storageKey.split('.').pop() ?? 'jpg';
    const key = StorageKeys.avatar(user.id, ext);
    const buf = await this.storage.getBuffer(asset.storageKey);
    await this.storage.putBuffer(key, buf, asset.mimeType);
    await this.storage.delete(asset.storageKey);
    await this.storage.delete(asset.thumbnailKey);
    await this.prisma.mediaAsset.delete({ where: { id: asset.id } });
    const old = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { avatarKey: true } });
    await this.prisma.user.update({ where: { id: user.id }, data: { avatarKey: key } });
    await this.storage.delete(old.avatarKey);
    return this.me(user.id);
  }

  /** GDPR Art. 20 – machine readable export of everything we store about the user. */
  async exportData(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { consents: true, subscription: true, devices: { select: { platform: true, createdAt: true } }, identities: { select: { provider: true, email: true, createdAt: true } } },
    });
    const [projects, jobs, renders, media, usage] = await Promise.all([
      this.prisma.project.findMany({ where: { userId } }),
      this.prisma.ttsJob.findMany({ where: { userId }, select: { id: true, createdAt: true, language: true, text: true, status: true, billableChars: true, credits: true, durationSec: true, audioKey: true } }),
      this.prisma.renderJob.findMany({ where: { userId }, select: { id: true, createdAt: true, status: true, aspectRatio: true, quality: true, outputKey: true } }),
      this.prisma.mediaAsset.findMany({ where: { userId }, select: { id: true, kind: true, originalName: true, sizeBytes: true, createdAt: true, storageKey: true } }),
      this.prisma.usagePeriod.findMany({ where: { userId } }),
    ]);
    const link = async (k: string | null) => (k ? this.storage.signedUrl(k, { ttlSec: 7 * 24 * 3600 }) : null);
    return {
      exportedAt: new Date().toISOString(),
      profile: {
        id: u.id,
        email: u.email,
        displayName: u.displayName,
        username: u.username,
        appLanguage: u.appLanguage,
        role: u.role,
        planCode: u.planCode,
        createdAt: u.createdAt,
        emailVerifiedAt: u.emailVerifiedAt,
        marketingConsent: u.marketingConsent,
      },
      identities: u.identities,
      consents: u.consents,
      subscription: u.subscription,
      devices: u.devices,
      usage,
      projects,
      generations: await Promise.all(jobs.map(async ({ audioKey, ...j }) => ({ ...j, audioUrl: await link(audioKey) }))),
      exports: await Promise.all(renders.map(async ({ outputKey, ...r }) => ({ ...r, videoUrl: await link(outputKey) }))),
      media: await Promise.all(media.map(async ({ storageKey, ...m }) => ({ ...m, url: await link(storageKey) }))),
    };
  }

  /** GDPR Art. 17 – irreversible deletion of the account, files and personal data. */
  async deleteAccount(user: AuthUser, confirmation: { password?: string; confirm: string }, ip?: string) {
    if (confirmation.confirm !== 'DELETE') throw Errors.validation({ confirm: 'Type DELETE to confirm' }, 'Type DELETE to confirm');
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (u.passwordHash && !(await this.passwords.verify(u.passwordHash, confirmation.password ?? ''))) throw Errors.invalidCredentials();
    const files = await this.storage.deletePrefix(StorageKeys.userPrefix(user.id));
    await this.revenueCat.deleteSubscriber(user.id).catch((e) => this.logger.warn(`RevenueCat delete failed: ${(e as Error).message}`));
    await this.prisma.$transaction([
      this.prisma.auditLog.updateMany({ where: { actorId: user.id }, data: { actorEmail: null } }),
      this.prisma.user.delete({ where: { id: user.id } }),
    ]);
    await this.audit.log(null, { action: 'user.self_delete', targetType: 'User', targetId: user.id, metadata: { files }, ip });
  }

  async registerDevice(userId: string, pushToken: string, platform: string) {
    await this.prisma.device.upsert({ where: { pushToken }, create: { userId, pushToken, platform }, update: { userId, platform } });
  }

  async removeDevice(userId: string, pushToken: string) {
    await this.prisma.device.deleteMany({ where: { userId, pushToken } });
  }
}
