import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import type { AuthTokens, RegisterInput } from '@vox/shared';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { AuditService } from '../audit/audit.service';
import { hmac, randomToken, safeEqual, sha256 } from '../common/crypto';
import { AppError, Errors } from '../common/errors';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';
import { PasswordService } from './password.service';
import { SocialAuthService, SocialProfile } from './social-auth.service';
import { TokenService } from './token.service';
import type { OneTimeTokenType } from '../generated/prisma/client';

export const TERMS_VERSION = '2026-11';
export const MAX_CODE_ATTEMPTS = 5;

interface Meta {
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  constructor(
    @Inject(ENV) private readonly env: Env,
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
  /**
   * Every e-mail carries two equivalent secrets: a long link token (for the link) and a 6-digit
   * code (easy to type on a phone). Requesting a new one invalidates the previous ones.
   */
  private async createOneTimeToken(userId: string, type: OneTimeTokenType, ttlMinutes: number): Promise<{ token: string; code: string }> {
    const token = randomToken(32);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.prisma.$transaction([
      this.prisma.oneTimeToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } }),
      this.prisma.oneTimeToken.create({
        data: { userId, type, tokenHash: sha256(token), codeHash: this.codeHash(userId, type, code), expiresAt: new Date(Date.now() + ttlMinutes * 60_000) },
      }),
    ]);
    return { token, code };
  }

  /** Codes are bound to the user and type and peppered with a server secret. */
  private codeHash(userId: string, type: OneTimeTokenType, code: string): string {
    return hmac(this.env.JWT_ACCESS_SECRET, `otp:${type}:${userId}:${code}`);
  }

  /** Valid, unused link token (without consuming it) – used by the e-mail landing pages. */
  async peekLinkToken(token: string, type: OneTimeTokenType) {
    const record = await this.prisma.oneTimeToken.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { select: { appLanguage: true, email: true } } } });
    if (!record || record.type !== type || record.usedAt || record.expiresAt < new Date()) return null;
    return record;
  }

  /** Language of the user a link belongs to (also for used/expired links, so error pages are localized). */
  async linkLanguage(token: string): Promise<string | null> {
    const record = await this.prisma.oneTimeToken.findUnique({ where: { tokenHash: sha256(token) }, select: { user: { select: { appLanguage: true } } } });
    return record?.user.appLanguage ?? null;
  }

  private async consumeOneTimeToken(token: string, type: OneTimeTokenType) {
    const record = await this.prisma.oneTimeToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!record || record.type !== type || record.usedAt || record.expiresAt < new Date()) {
      throw new AppError('INVALID_LINK', 'Link is invalid or has expired', 400, { token: 'Link is invalid or has expired' });
    }
    const res = await this.prisma.oneTimeToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
    if (res.count === 0) throw new AppError('INVALID_LINK', 'Link already used', 400, { token: 'Link already used' });
    return record;
  }

  /**
   * Consumes the 6-digit code of the latest active token for this e-mail. After
   * MAX_CODE_ATTEMPTS wrong codes the token is burned (brute force protection on top of the
   * per-IP rate limit). Errors are identical for unknown e-mails (no account enumeration).
   */
  private async consumeCode(email: string, code: string, type: OneTimeTokenType) {
    const invalid = () => new AppError('INVALID_CODE', 'The code is invalid or has expired', 400, { code: 'The code is invalid or has expired' });
    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) throw invalid();
    const record = await this.prisma.oneTimeToken.findFirst({
      where: { userId: user.id, type, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!record?.codeHash) throw invalid();
    if (!safeEqual(record.codeHash, this.codeHash(user.id, type, code))) {
      const updated = await this.prisma.oneTimeToken.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
      if (updated.attempts >= MAX_CODE_ATTEMPTS) {
        await this.prisma.oneTimeToken.update({ where: { id: record.id }, data: { usedAt: new Date() } });
        throw new AppError('CODE_ATTEMPTS_EXCEEDED', 'Too many wrong codes. Request a new e-mail.', 400, { code: 'Too many wrong codes' });
      }
      throw invalid();
    }
    const res = await this.prisma.oneTimeToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
    if (res.count === 0) throw invalid();
    return record;
  }

  private consume(input: { token?: string; email?: string; code?: string }, type: OneTimeTokenType) {
    if (input.token) return this.consumeOneTimeToken(input.token, type);
    return this.consumeCode(input.email!, input.code!, type);
  }

  async sendVerification(userId: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.emailVerifiedAt) return;
    const { token, code } = await this.createOneTimeToken(user.id, 'EMAIL_VERIFY', 60 * 48);
    await this.mail.sendVerification(user.email, user.appLanguage, token, code);
  }

  async verifyEmail(input: { token?: string; email?: string; code?: string }): Promise<void> {
    const record = await this.consume(input, 'EMAIL_VERIFY');
    await this.prisma.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } });
  }

  /** Always succeeds from the client's point of view (no account enumeration). */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.blockedAt) return;
    const { token, code } = await this.createOneTimeToken(user.id, 'PASSWORD_RESET', 60);
    await this.mail.sendPasswordReset(user.email, user.appLanguage, token, code);
  }

  async resetPassword(input: { token?: string; email?: string; code?: string; password: string }, meta: Meta): Promise<void> {
    const record = await this.consume(input, 'PASSWORD_RESET');
    await this.prisma.user.update({
      where: { id: record.userId },
      data: { passwordHash: await this.passwords.hash(input.password), emailVerifiedAt: new Date() },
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
