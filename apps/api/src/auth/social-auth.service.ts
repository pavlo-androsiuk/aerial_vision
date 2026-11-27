import { Inject, Injectable } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, JWTPayload } from 'jose';
import { createHash } from 'node:crypto';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';
import { Errors } from '../common/errors';

export interface SocialProfile {
  provider: 'GOOGLE' | 'APPLE';
  providerUserId: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

/**
 * Verifies identity tokens issued to the mobile app by Google Sign-In and Sign in with Apple.
 * Signatures are checked against the providers' public JWKS; audience must be one of our
 * configured client ids, so tokens minted for other apps are rejected.
 */
@Injectable()
export class SocialAuthService {
  private readonly googleJwks = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
  private readonly appleJwks = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));

  constructor(@Inject(ENV) private readonly env: Env) {}

  async verifyGoogle(idToken: string): Promise<SocialProfile> {
    if (!this.env.GOOGLE_CLIENT_IDS.length) throw Errors.unavailable('GOOGLE_NOT_CONFIGURED', 'Google Sign-In is not configured');
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(idToken, this.googleJwks, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: this.env.GOOGLE_CLIENT_IDS,
      }));
    } catch {
      throw Errors.unauthorized('Invalid Google token');
    }
    const email = String(payload.email ?? '');
    if (!email) throw Errors.unauthorized('Google account has no e-mail');
    return {
      provider: 'GOOGLE',
      providerUserId: String(payload.sub),
      email: email.toLowerCase(),
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === 'string' ? payload.name : undefined,
    };
  }

  async verifyApple(idToken: string, rawNonce?: string): Promise<SocialProfile> {
    if (!this.env.APPLE_AUDIENCES.length) throw Errors.unavailable('APPLE_NOT_CONFIGURED', 'Sign in with Apple is not configured');
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(idToken, this.appleJwks, { issuer: 'https://appleid.apple.com', audience: this.env.APPLE_AUDIENCES }));
    } catch {
      throw Errors.unauthorized('Invalid Apple token');
    }
    if (rawNonce) {
      const expected = createHash('sha256').update(rawNonce).digest('hex');
      if (payload.nonce !== expected) throw Errors.unauthorized('Invalid Apple token nonce');
    }
    const email = String(payload.email ?? '');
    if (!email) throw Errors.unauthorized('Apple account has no e-mail');
    return {
      provider: 'APPLE',
      providerUserId: String(payload.sub),
      email: email.toLowerCase(),
      emailVerified: payload.email_verified === true || payload.email_verified === 'true',
    };
  }
}
