import { Injectable, Logger } from '@nestjs/common';
import type { AuthTokens, RegisterInput } from '@vox/shared';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { AuditService } from '../audit/audit.service';
import { randomToken, sha256 } from '../common/crypto';
import { Errors } from '../common/errors';
import { PasswordService } from './password.service';
import { SocialAuthService, SocialProfile } from './social-auth.service';
import { TokenService } from './token.service';
import type { OneTimeTokenType } from '../generated/prisma/client';

export const TERMS_VERSION = '2026-11';

interface Meta {
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
    private readonly social: SocialAuthService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  async register(input: RegisterInput, meta: Meta): Promise<AuthTokens> {
    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw Errors.conflict('EMAIL_TAKEN', 'An account with this e-mail already exists');
    const now = new Date();
    const user = await this.prisma.user.create({
      data: {
        email: input.email,
        passwordHash: await this.passwords.hash(input.password),
        displayName: input.displayName ?? input.email.split('@')[0],
        appLanguage: input.appLanguage ?? 'pl',
        termsAcceptedAt: now,
        privacyAcceptedAt: now,
        marketingConsent: input.marketingConsent ?? false,
        identities: { create: { provider: 'EMAIL', providerUserId: input.email, email: input.email } },
        consents: {
          create: [
            { type: 'TERMS', granted: true, version: TERMS_VERSION, ip: meta.ip },
            { type: 'PRIVACY', granted: true, version: TERMS_VERSION, ip: meta.ip },
            { type: 'MARKETING', granted: input.marketingConsent ?? false, version: TERMS_VERSION, ip: meta.ip },
          ],
        },
      },
    });
    await this.sendVerification(user.id);
    await this.audit.log({ id: user.id, email: user.email }, { action: 'auth.register', targetType: 'User', targetId: user.id, ip: meta.ip });
    return this.tokens.issue(user, meta);
  }

  async login(email: string, password: string, meta: Meta): Promise<AuthTokens> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    const ok = await this.passwords.verify(user?.passwordHash, password);
    if (!user || !ok) throw Errors.invalidCredentials();
    if (user.blockedAt) throw Errors.blocked();
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return this.tokens.issue(user, meta);
  }

  refresh(refreshToken: string, meta: Meta): Promise<AuthTokens> {
    return this.tokens.rotate(refreshToken, meta);
  }

  logout(refreshToken: string): Promise<void> {
    return this.tokens.revoke(refreshToken);
  }

  async socialLogin(kind: 'google' | 'apple', idToken: string, opts: { nonce?: string; displayName?: string }, meta: Meta): Promise<AuthTokens & { isNewUser: boolean }> {
    const profile = kind === 'google' ? await this.social.verifyGoogle(idToken) : await this.social.verifyApple(idToken, opts.nonce);
    const { user, isNewUser } = await this.findOrCreateSocialUser(profile, opts.displayName, meta);
    if (user.blockedAt) throw Errors.blocked();
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const tokens = await this.tokens.issue(user, meta);
    return { ...tokens, isNewUser };
  }

  private async findOrCreateSocialUser(profile: SocialProfile, displayName: string | undefined, meta: Meta) {
    const identity = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider: profile.provider, providerUserId: profile.providerUserId } },
      include: { user: true },
    });
    if (identity) return { user: identity.user, isNewUser: false };

    const byEmail = await this.prisma.user.findUnique({ where: { email: profile.email } });
    if (byEmail) {
      // Only link automatically when the provider vouches for the e-mail address.
      if (!profile.emailVerified) throw Errors.conflict('EMAIL_TAKEN', 'An account with this e-mail already exists. Sign in with your password.');
      await this.prisma.authIdentity.create({
        data: { userId: byEmail.id, provider: profile.provider, providerUserId: profile.providerUserId, email: profile.email },
      });
      if (!byEmail.emailVerifiedAt) await this.prisma.user.update({ where: { id: byEmail.id }, data: { emailVerifiedAt: new Date() } });
      return { user: byEmail, isNewUser: false };
    }
    const now = new Date();
    const user = await this.prisma.user.create({
      data: {
        email: profile.email,
        displayName: displayName || profile.name || profile.email.split('@')[0],
        emailVerifiedAt: profile.emailVerified ? now : null,
        termsAcceptedAt: now,
        privacyAcceptedAt: now,
        identities: { create: { provider: profile.provider, providerUserId: profile.providerUserId, email: profile.email } },
        consents: {
          create: [
            { type: 'TERMS', granted: true, version: TERMS_VERSION, ip: meta.ip },
            { type: 'PRIVACY', granted: true, version: TERMS_VERSION, ip: meta.ip },
          ],
        },
      },
    });
    if (!profile.emailVerified) await this.sendVerification(user.id);
    await this.audit.log({ id: user.id, email: user.email }, { action: `auth.register.${profile.provider.toLowerCase()}`, targetType: 'User', targetId: user.id, ip: meta.ip });
    return { user, isNewUser: true };
  }

  // ------------------------------------------------------------- one-time tokens
  private async createOneTimeToken(userId: string, type: OneTimeTokenType, ttlMinutes: number): Promise<string> {
    const token = randomToken(32);
    await this.prisma.$transaction([
      this.prisma.oneTimeToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } }),
      this.prisma.oneTimeToken.create({ data: { userId, type, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ttlMinutes * 60_000) } }),
    ]);
    return token;
  }

  private async consumeOneTimeToken(token: string, type: OneTimeTokenType) {
    const record = await this.prisma.oneTimeToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!record || record.type !== type || record.usedAt || record.expiresAt < new Date()) {
      throw Errors.validation({ token: 'Link is invalid or has expired' }, 'Link is invalid or has expired');
    }
    const res = await this.prisma.oneTimeToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
    if (res.count === 0) throw Errors.validation({ token: 'Link already used' }, 'Link already used');
    return record;
  }

  async sendVerification(userId: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.emailVerifiedAt) return;
    const token = await this.createOneTimeToken(user.id, 'EMAIL_VERIFY', 60 * 48);
    await this.mail.sendVerification(user.email, user.appLanguage, token);
  }

  async verifyEmail(token: string): Promise<void> {
    const record = await this.consumeOneTimeToken(token, 'EMAIL_VERIFY');
    await this.prisma.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } });
  }

  /** Always succeeds from the client's point of view (no account enumeration). */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.blockedAt) return;
    const token = await this.createOneTimeToken(user.id, 'PASSWORD_RESET', 60);
    await this.mail.sendPasswordReset(user.email, user.appLanguage, token);
  }

  async resetPassword(token: string, password: string, meta: Meta): Promise<void> {
    const record = await this.consumeOneTimeToken(token, 'PASSWORD_RESET');
    await this.prisma.user.update({
      where: { id: record.userId },
      data: { passwordHash: await this.passwords.hash(password), emailVerifiedAt: new Date() },
    });
    await this.tokens.revokeAll(record.userId);
    await this.audit.log({ id: record.userId, email: '' }, { action: 'auth.password_reset', targetType: 'User', targetId: record.userId, ip: meta.ip });
  }

  async changePassword(userId: string, current: string, next: string, meta: Meta): Promise<AuthTokens> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.passwordHash && !(await this.passwords.verify(user.passwordHash, current))) throw Errors.invalidCredentials();
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await this.passwords.hash(next) } });
    await this.tokens.revokeAll(userId);
    const fresh = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await this.audit.log({ id: user.id, email: user.email }, { action: 'auth.password_change', targetType: 'User', targetId: user.id, ip: meta.ip });
    return this.tokens.issue(fresh, meta);
  }
}
