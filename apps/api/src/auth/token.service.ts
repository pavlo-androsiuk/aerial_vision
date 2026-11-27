import { Inject, Injectable } from '@nestjs/common';
import { jwtVerify, SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';
import type { AuthTokens } from '@vox/shared';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { randomToken, sha256 } from '../common/crypto';
import { Errors } from '../common/errors';
import type { User } from '../generated/prisma/client';

export interface AccessPayload {
  sub: string;
  role: string;
  tv: number;
}

/**
 * Short-lived JWT access tokens + rotating opaque refresh tokens.
 * Refresh tokens are stored hashed; re-use of a rotated token revokes the whole family
 * (stolen-token detection).
 */
@Injectable()
export class TokenService {
  private readonly key: Uint8Array;
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
  ) {
    this.key = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
  }

  async signAccess(user: Pick<User, 'id' | 'role' | 'tokenVersion'>): Promise<{ token: string; expiresAt: Date }> {
    const expiresAt = new Date(Date.now() + this.env.ACCESS_TOKEN_TTL_SEC * 1000);
    const token = await new SignJWT({ role: user.role, tv: user.tokenVersion })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuedAt()
      .setIssuer('vox-studio-api')
      .setAudience('vox-studio')
      .setJti(randomUUID())
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
      .sign(this.key);
    return { token, expiresAt };
  }

  async verifyAccess(token: string): Promise<AccessPayload> {
    try {
      const { payload } = await jwtVerify(token, this.key, { issuer: 'vox-studio-api', audience: 'vox-studio', algorithms: ['HS256'] });
      return { sub: String(payload.sub), role: String(payload.role), tv: Number(payload.tv ?? 0) };
    } catch {
      throw Errors.unauthorized('Session expired');
    }
  }

  async issue(user: Pick<User, 'id' | 'role' | 'tokenVersion'>, meta: { ip?: string; userAgent?: string }, familyId: string = randomUUID()): Promise<AuthTokens> {
    const access = await this.signAccess(user);
    const refresh = randomToken(48);
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: sha256(refresh),
        expiresAt: new Date(Date.now() + this.env.REFRESH_TOKEN_TTL_DAYS * 86400_000),
        ip: meta.ip,
        userAgent: meta.userAgent?.slice(0, 300),
      },
    });
    return { accessToken: access.token, refreshToken: refresh, accessTokenExpiresAt: access.expiresAt.toISOString() };
  }

  async rotate(refreshToken: string, meta: { ip?: string; userAgent?: string }): Promise<AuthTokens> {
    const hash = sha256(refreshToken);
    const existing = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hash }, include: { user: true } });
    if (!existing) throw Errors.unauthorized('Invalid session');
    if (existing.revokedAt) {
      // Token re-use: someone replayed an already rotated token → kill the whole session family.
      await this.prisma.refreshToken.updateMany({ where: { familyId: existing.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      throw Errors.unauthorized('Session revoked');
    }
    if (existing.expiresAt < new Date()) throw Errors.unauthorized('Session expired');
    if (existing.user.blockedAt) throw Errors.blocked();

    const tokens = await this.issue(existing.user, meta, existing.familyId);
    const created = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(tokens.refreshToken) } });
    // Conditional revoke guards against two concurrent refreshes with the same token.
    const res = await this.prisma.refreshToken.updateMany({
      where: { id: existing.id, revokedAt: null },
      data: { revokedAt: new Date(), replacedById: created?.id },
    });
    if (res.count === 0) {
      await this.prisma.refreshToken.updateMany({ where: { familyId: existing.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      throw Errors.unauthorized('Session revoked');
    }
    return tokens;
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { tokenHash: sha256(refreshToken), revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async revokeAll(userId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
      this.prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } }),
    ]);
  }
}
