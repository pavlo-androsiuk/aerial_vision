import { auth, createTestApp, registerUser, TestContext } from '../helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => ctx.close());

const lastMail = (to: string) => [...ctx.mail.outbox].reverse().find((x) => x.to === to)!;
const tokenFromMail = (to: string) => /token=([A-Za-z0-9_\-%]+)/.exec(lastMail(to).text)![1]!;
const codeFromMail = (to: string) => {
  const m = /\b(\d{3}) (\d{3})\b/.exec(lastMail(to).text)!;
  return `${m[1]}${m[2]}`;
};

describe('registration & login', () => {
  it('validates input and requires consents', async () => {
    const res = await ctx.http.post('/v1/auth/register').send({ email: 'not-an-email', password: 'short', acceptTerms: false, acceptPrivacy: true }).expect(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(Object.keys(res.body.details)).toEqual(expect.arrayContaining(['email', 'password', 'acceptTerms']));
  });

  it('registers, stores consents, sends a localized verification e-mail and rejects duplicates', async () => {
    const body = { email: 'Anna.Kowalska@Example.com', password: 'Bezpieczne123', acceptTerms: true, acceptPrivacy: true, appLanguage: 'uk', marketingConsent: true };
    const res = await ctx.http.post('/v1/auth/register').send(body).expect(201);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.refreshToken).toBeTruthy();
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'anna.kowalska@example.com' }, include: { consents: true } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.consents.map((c) => c.type).sort()).toEqual(['MARKETING', 'PRIVACY', 'TERMS']);
    expect(ctx.mail.outbox.at(-1)!.subject).toContain('підтвердіть e-mail');
    await ctx.http.post('/v1/auth/register').send(body).expect(409);
  });

  it('logs in with correct credentials only', async () => {
    await ctx.http.post('/v1/auth/login').send({ email: 'anna.kowalska@example.com', password: 'wrong-password1' }).expect(401);
    const res = await ctx.http.post('/v1/auth/login').send({ email: 'ANNA.kowalska@example.com', password: 'Bezpieczne123' }).expect(200);
    const me = await ctx.http.get('/v1/me').set(auth(res.body.accessToken)).expect(200);
    expect(me.body.email).toBe('anna.kowalska@example.com');
    expect(me.body.emailVerified).toBe(false);
    expect(me.body.usage.plan.code).toBe('FREE');
  });

  it('verifies e-mail with a single-use token', async () => {
    const token = decodeURIComponent(tokenFromMail('anna.kowalska@example.com'));
    await ctx.http.post('/v1/auth/verify-email').send({ token }).expect(204);
    await ctx.http.post('/v1/auth/verify-email').send({ token }).expect(400);
    const u = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'anna.kowalska@example.com' } });
    expect(u.emailVerifiedAt).not.toBeNull();
  });
});

describe('sessions', () => {
  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const u = await registerUser(ctx);
    const r1 = await ctx.http.post('/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(200);
    expect(r1.body.refreshToken).not.toBe(u.refreshToken);
    // replaying the old token = theft signal → whole family revoked
    await ctx.http.post('/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
    await ctx.http.post('/v1/auth/refresh').send({ refreshToken: r1.body.refreshToken }).expect(401);
  });

  it('logout revokes the refresh token', async () => {
    const u = await registerUser(ctx);
    await ctx.http.post('/v1/auth/logout').send({ refreshToken: u.refreshToken }).expect(204);
    await ctx.http.post('/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
  });

  it('password reset works once, invalidates existing sessions and does not leak accounts', async () => {
    const u = await registerUser(ctx);
    await ctx.http.post('/v1/auth/forgot-password').send({ email: 'nobody@example.com' }).expect(204);
    await ctx.http.post('/v1/auth/forgot-password').send({ email: u.email }).expect(204);
    const token = decodeURIComponent(tokenFromMail(u.email));
    await ctx.http.post('/v1/auth/reset-password').send({ token, password: 'NoweHaslo4567' }).expect(204);
    await ctx.http.post('/v1/auth/reset-password').send({ token, password: 'NoweHaslo4567' }).expect(400);
    await ctx.http.get('/v1/me').set(auth(u.token)).expect(401);
    await ctx.http.post('/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
    await ctx.http.post('/v1/auth/login').send({ email: u.email, password: 'NoweHaslo4567' }).expect(200);
  });

  it('change password requires the current password', async () => {
    const u = await registerUser(ctx);
    await ctx.http.post('/v1/auth/change-password').set(auth(u.token)).send({ currentPassword: 'zle-haslo-1', newPassword: 'InneHaslo999' }).expect(401);
    const r = await ctx.http.post('/v1/auth/change-password').set(auth(u.token)).send({ currentPassword: u.password, newPassword: 'InneHaslo999' }).expect(200);
    await ctx.http.get('/v1/me').set(auth(u.token)).expect(401);
    await ctx.http.get('/v1/me').set(auth(r.body.accessToken)).expect(200);
  });

  it('rejects forged and missing tokens', async () => {
    await ctx.http.get('/v1/me').expect(401);
    await ctx.http.get('/v1/me').set(auth('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.invalid')).expect(401);
  });

  it('rejects Apple tokens that are not signed by Apple', async () => {
    const fake = 'eyJhbGciOiJSUzI1NiIsImtpZCI6IngifQ.eyJpc3MiOiJodHRwczovL2FwcGxlaWQuYXBwbGUuY29tIiwiYXVkIjoiYWkudm94c3R1ZGlvLmFwcCJ9.c2ln';
    const res = await ctx.http.post('/v1/auth/apple').send({ idToken: fake });
    expect([401, 503]).toContain(res.status);
  });
});

describe('6-digit e-mail codes', () => {
  it('puts a 6-digit code in the subject and body and verifies the e-mail with it', async () => {
    const u = await registerUser(ctx, { verify: false });
    const code = codeFromMail(u.email);
    expect(code).toMatch(/^\d{6}$/);
    expect(lastMail(u.email).subject).toContain(code);
    expect(lastMail(u.email).text).toContain('/v1/links/verify-email?token=');
    await ctx.http.post('/v1/auth/verify-email').send({ email: u.email, code: code === '000000' ? '111111' : '000000' }).expect(400);
    await ctx.http.post('/v1/auth/verify-email').send({ email: u.email.toUpperCase(), code }).expect(204);
    const me = await ctx.http.get('/v1/me').set(auth(u.token)).expect(200);
    expect(me.body.emailVerified).toBe(true);
    // single use
    const again = await ctx.http.post('/v1/auth/verify-email').send({ email: u.email, code }).expect(400);
    expect(again.body.code).toBe('INVALID_CODE');
  });

  it('burns the code after 5 wrong attempts', async () => {
    const u = await registerUser(ctx, { verify: false });
    const code = codeFromMail(u.email);
    const wrong = code === '999999' ? '999998' : '999999';
    const codes: string[] = [];
    for (let i = 0; i < 5; i++) codes.push((await ctx.http.post('/v1/auth/verify-email').send({ email: u.email, code: wrong })).body.code);
    expect(codes.slice(0, 4).every((c) => c === 'INVALID_CODE')).toBe(true);
    expect(codes[4]).toBe('CODE_ATTEMPTS_EXCEEDED');
    // even the right code no longer works – a new e-mail is required
    await ctx.http.post('/v1/auth/verify-email').send({ email: u.email, code }).expect(400);
    await ctx.http.post('/v1/auth/resend-verification').set(auth(u.token)).expect(204);
    await ctx.http.post('/v1/auth/verify-email').send({ email: u.email, code: codeFromMail(u.email) }).expect(204);
  });

  it('does not reveal whether an e-mail exists', async () => {
    const res = await ctx.http.post('/v1/auth/verify-email').send({ email: 'nobody@example.com', code: '123456' }).expect(400);
    expect(res.body.code).toBe('INVALID_CODE');
  });

  it('resets the password with e-mail + code', async () => {
    const u = await registerUser(ctx);
    await ctx.http.post('/v1/auth/forgot-password').send({ email: u.email }).expect(204);
    const code = codeFromMail(u.email);
    await ctx.http.post('/v1/auth/reset-password').send({ email: u.email, code, password: 'KodHasla12345' }).expect(204);
    await ctx.http.get('/v1/me').set(auth(u.token)).expect(401);
    await ctx.http.post('/v1/auth/login').send({ email: u.email, password: 'KodHasla12345' }).expect(200);
  });
});

describe('e-mail link landing pages', () => {
  it('verification page needs a click (GET never consumes the token)', async () => {
    const u = await registerUser(ctx, { verify: false, language: 'uk' });
    const token = decodeURIComponent(tokenFromMail(u.email));
    const page = await ctx.http.get(`/v1/links/verify-email?token=${encodeURIComponent(token)}`).expect(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.text).toContain('Підтвердіть e-mail');
    expect(page.text).toContain('<form method="post">');
    expect(page.text).not.toContain(u.email); // address is masked
    await ctx.http.get(`/v1/links/verify-email?token=${encodeURIComponent(token)}`).expect(200); // e.g. mail scanner
    const done = await ctx.http.post('/v1/links/verify-email').type('form').send({ token }).expect(200);
    expect(done.text).toContain('E-mail підтверджено');
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).emailVerifiedAt).not.toBeNull();
    const reused = await ctx.http.post('/v1/links/verify-email').type('form').send({ token }).expect(200);
    expect(reused.text).toContain('Посилання недійсне');
  });

  it('password can be reset in the browser', async () => {
    const u = await registerUser(ctx);
    await ctx.http.post('/v1/auth/forgot-password').send({ email: u.email }).expect(204);
    const token = decodeURIComponent(tokenFromMail(u.email));
    const form = await ctx.http.get(`/v1/links/reset-password?token=${encodeURIComponent(token)}`).expect(200);
    expect(form.text).toContain('Ustaw nowe hasło');
    const mismatch = await ctx.http.post('/v1/links/reset-password').type('form').send({ token, password: 'WebHaslo12345', repeat: 'Inne12345678' }).expect(200);
    expect(mismatch.text).toContain('Hasła nie są takie same');
    const weak = await ctx.http.post('/v1/links/reset-password').type('form').send({ token, password: 'krotkie', repeat: 'krotkie' }).expect(200);
    expect(weak.text).toContain('min. 10 znaków');
    const ok = await ctx.http.post('/v1/links/reset-password').type('form').send({ token, password: 'WebHaslo12345', repeat: 'WebHaslo12345' }).expect(200);
    expect(ok.text).toContain('Hasło zostało zmienione');
    await ctx.http.post('/v1/auth/login').send({ email: u.email, password: 'WebHaslo12345' }).expect(200);
  });

  it('shows an error page for unknown links', async () => {
    const res = await ctx.http.get('/v1/links/reset-password?token=not-a-real-token-at-all-1234').set('Accept-Language', 'en-GB').expect(200);
    expect(res.text).toContain('This link is invalid');
  });
});

describe('authorization', () => {
  it('blocks a user immediately, even with a valid access token', async () => {
    const admin = await registerUser(ctx, { role: 'ADMIN' });
    const u = await registerUser(ctx);
    await ctx.http.get('/v1/me').set(auth(u.token)).expect(200);
    await ctx.http.patch(`/v1/admin/users/${u.id}`).set(auth(admin.token)).send({ blocked: true, blockReason: 'spam' }).expect(200);
    const res = await ctx.http.get('/v1/me').set(auth(u.token));
    expect([401, 403]).toContain(res.status);
    await ctx.http.post('/v1/auth/login').send({ email: u.email, password: u.password }).expect(403);
    const log = await ctx.prisma.auditLog.findFirst({ where: { action: 'admin.user.update', targetId: u.id } });
    expect(log?.actorId).toBe(admin.id);
  });

  it('enforces roles on the server', async () => {
    const user = await registerUser(ctx);
    const admin = await registerUser(ctx, { role: 'ADMIN' });
    const superAdmin = await registerUser(ctx, { role: 'SUPER_ADMIN' });
    await ctx.http.get('/v1/admin/stats').set(auth(user.token)).expect(403);
    await ctx.http.get('/v1/admin/stats').set(auth(admin.token)).expect(200);
    // ADMIN cannot change roles or pricing; SUPER_ADMIN can
    await ctx.http.patch(`/v1/admin/users/${user.id}`).set(auth(admin.token)).send({ role: 'ADMIN' }).expect(403);
    await ctx.http.patch('/v1/admin/plans/PRO').set(auth(admin.token)).send({ monthlyCredits: 1 }).expect(403);
    await ctx.http.patch(`/v1/admin/users/${user.id}`).set(auth(superAdmin.token)).send({ role: 'ADMIN' }).expect(200);
    await ctx.http.patch(`/v1/admin/users/${superAdmin.id}`).set(auth(superAdmin.token)).send({ blocked: true }).expect(403);
  });
});

describe('rate limiting', () => {
  it('throttles repeated login attempts', async () => {
    process.env.DISABLE_RATE_LIMIT = '0';
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 12; i++) {
        const r = await ctx.http.post('/v1/auth/login').send({ email: 'brute@example.com', password: 'x' });
        statuses.push(r.status);
      }
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(statuses.at(-1)).toBe(429);
    } finally {
      process.env.DISABLE_RATE_LIMIT = '1';
    }
  });
});
