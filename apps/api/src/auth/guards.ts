import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@vox/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser, IS_PUBLIC, ROLES } from '../common/decorators';
import { Errors } from '../common/errors';
import { TokenService } from './token.service';

/**
 * Global guard: every endpoint requires a valid access token unless marked @Public().
 * The user row is re-read on every request so blocking an account or changing a role
 * takes effect immediately (not only when the JWT expires).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) {
      if (isPublic) return true;
      throw Errors.unauthorized();
    }
    let payload;
    try {
      payload = await this.tokens.verifyAccess(token);
    } catch (e) {
      if (isPublic) return true;
      throw e;
    }
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true, blockedAt: true, emailVerifiedAt: true, planCode: true, tokenVersion: true },
    });
    if (!user || user.tokenVersion !== payload.tv) throw Errors.unauthorized('Session expired');
    if (user.blockedAt) throw Errors.blocked();
    const authUser: AuthUser = {
      id: user.id,
      email: user.email,
      role: user.role,
      emailVerified: !!user.emailVerifiedAt,
      planCode: user.planCode,
    };
    req.user = authUser;
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    if (!roles?.length) return true;
    const user: AuthUser | undefined = ctx.switchToHttp().getRequest().user;
    if (!user) throw Errors.unauthorized();
    if (!roles.includes(user.role)) throw Errors.forbidden();
    return true;
  }
}
