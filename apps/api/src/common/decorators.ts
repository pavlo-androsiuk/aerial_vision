import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@vox/shared';

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';
export const ALLOW_UNVERIFIED = 'allowUnverified';

/** Endpoint does not require authentication. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Endpoint requires one of the roles (checked on the server for every request). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  emailVerified: boolean;
  planCode: 'FREE' | 'PRO' | 'BUSINESS';
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});

export const ClientIp = createParamDecorator((_: unknown, ctx: ExecutionContext): string | undefined => {
  const req = ctx.switchToHttp().getRequest();
  return req.ip;
});
