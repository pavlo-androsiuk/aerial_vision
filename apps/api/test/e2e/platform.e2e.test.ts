import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { RetentionService } from '../../src/retention/retention.service';
import { ProviderBudgetService } from '../../src/tts/provider-budget.service';
import { auth, createTestApp, registerUser, TestContext, voiceId, waitFor } from '../helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => ctx.close());

const rcEvent = (id: string, type: string, appUserId: string, extra: Record<string, unknown> = {}) => ({
  api_version: '1.0',
  event: { id, type, app_user_id: appUserId, entitlement_ids: ['pro'], product_id: 'vox_pro_monthly', store: 'APP_STORE', purchased_at_ms: Date.now(), expiration_at_ms: Date.now() + 30 * 86400_000, ...extra },
});

describe('RevenueCat webhook', () => {
  it('rejects unauthenticated calls', async () => {
    await ctx.http.post('/v1/billing/revenuecat/webhook').send(rcEvent('e0', 'INITIAL_PURCHASE', 'x')).expect(401);
    await ctx.http.post('/v1/billing/revenuecat/webhook').set('Authorization', 'Bearer wrong').send(rcEvent('e0', 'INITIAL_PURCHASE', 'x')).expect(401);
  });

  it('upgrades on purchase, is idempotent and downgrades on expiration', async () => {
    const u = await registerUser(ctx);
    const send = (body: unknown) => ctx.http.post('/v1/billing/revenuecat/webhook').set('Authorization', 'Bearer rc-webhook-secret').send(body as object);
    const r1 = await send(rcEvent('evt-1', 'INITIAL_PURCHASE', u.id)).expect(200);
    expect(r1.body.status).toBe('applied');
    let me = await ctx.http.get('/v1/me').set(auth(u.token)).expect(200);
    expect(me.body.planCode).toBe('PRO');
    expect(me.body.subscription).toMatchObject({ planCode: 'PRO', status: 'ACTIVE', store: 'APP_STORE', productId: 'vox_pro_monthly' });
    expect(me.body.usage.plan.code).toBe('PRO');
    const dup = await send(rcEvent('evt-1', 'INITIAL_PURCHASE', u.id)).expect(200);
    expect(dup.body.status).toBe('duplicate');
    await send(rcEvent('evt-2', 'EXPIRATION', u.id, { expiration_at_ms: Date.now() - 1000 })).expect(200);
    me = await ctx.http.get('/v1/me').set(auth(u.token)).expect(200);
    expect(me.body.planCode).toBe('FREE');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'billing.plan_changed', targetId: u.id } })).toBe(2);
  });

  it('exposes the plan catalogue publicly for the paywall', async () => {
    const res = await ctx.http.get('/v1/billing/plans').expect(200);
    expect(res.body.map((p: { code: string }) => p.code)).toEqual(['FREE', 'PRO', 'BUSINESS']);
    expect(res.body.every((p: { monthlyCredits: number }) => Number.isFinite(p.monthlyCredits))).toBe(true);
  });
});

describe('admin panel API', () => {
  it('reports stats, usage and providers', async () => {
    const admin = await registerUser(ctx, { role: 'ADMIN' });
    const stats = await ctx.http.get('/v1/admin/stats').set(auth(admin.token)).expect(200);
    expect(stats.body.users.total).toBeGreaterThan(0);
    expect(stats.body.queues.tts).toBeDefined();
    const usage = await ctx.http.get('/v1/admin/usage?days=7').set(auth(admin.token)).expect(200);
    expect(Array.isArray(usage.body.tts)).toBe(true);
    const providers = await ctx.http.get('/v1/admin/providers').set(auth(admin.token)).expect(200);
    const el = providers.body.find((p: { id: string }) => p.id === 'elevenlabs');
    expect(el.configured).toBe(true);
    expect(el.voices.enabled).toBeGreaterThanOrEqual(24);
  });

  it('searches users and grants plans with an audit trail', async () => {
    const admin = await registerUser(ctx, { role: 'ADMIN' });
    const u = await registerUser(ctx);
    const list = await ctx.http.get(`/v1/admin/users?q=${encodeURIComponent(u.email.slice(0, 12))}`).set(auth(admin.token)).expect(200);
    expect(list.body.items.some((x: { id: string }) => x.id === u.id)).toBe(true);
    await ctx.http.patch(`/v1/admin/users/${u.id}`).set(auth(admin.token)).send({ planCode: 'BUSINESS', bonusCredits: 500 }).expect(200);
    const detail = await ctx.http.get(`/v1/admin/users/${u.id}`).set(auth(admin.token)).expect(200);
    expect(detail.body.planCode).toBe('BUSINESS');
    expect(detail.body.subscription.store).toBe('ADMIN');
    expect(detail.body.entitlements.creditLimit).toBe(150_500);
    expect(detail.body).not.toHaveProperty('passwordHash');
    const logs = await ctx.http.get(`/v1/admin/audit-logs?targetId=${u.id}`).set(auth(admin.token)).expect(200);
    expect(logs.body.items[0].metadata.planCode).toEqual({ from: 'FREE', to: 'BUSINESS' });
    // an admin-granted plan is not removed by a store expiration event
    await ctx.http.post('/v1/billing/revenuecat/webhook').set('Authorization', 'rc-webhook-secret').send(rcEvent('evt-x', 'EXPIRATION', u.id, { expiration_at_ms: 1 })).expect(200);
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).planCode).toBe('BUSINESS');
  });

  it('lets a super admin change pricing/limits and disable voices', async () => {
    const sa = await registerUser(ctx, { role: 'SUPER_ADMIN' });
    await ctx.http.patch('/v1/admin/plans/FREE').set(auth(sa.token)).send({ monthlyCredits: 2500 }).expect(200);
    const u = await registerUser(ctx);
    const me = await ctx.http.get('/v1/me').set(auth(u.token)).expect(200);
    expect(me.body.usage.creditLimit).toBe(2500);
    await ctx.http.patch('/v1/admin/providers/elevenlabs').set(auth(sa.token)).send({ pricing: { eleven_multilingual_v2: { usdPerMillionChars: 120, creditMultiplier: 1 } } }).expect(200);
    const v = await voiceId(ctx, { language: 'pl', tier: 'basic', gender: 'male' });
    await ctx.http.patch(`/v1/admin/voices/${v}`).set(auth(sa.token)).send({ enabled: false }).expect(200);
    const voices = await ctx.http.get('/v1/voices?language=pl').set(auth(u.token)).expect(200);
    expect(voices.body.find((x: { id: string }) => x.id === v)).toBeUndefined();
    await ctx.http.patch(`/v1/admin/voices/${v}`).set(auth(sa.token)).send({ enabled: true }).expect(200);
    const actions = (await ctx.prisma.auditLog.findMany({ where: { actorId: sa.id } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['admin.plan.update', 'admin.provider.update', 'admin.voice.update']));
  });

  it('validates caption style edits and protects built-in presets', async () => {
    const admin = await registerUser(ctx, { role: 'ADMIN' });
    await ctx.http.put('/v1/admin/caption-styles/neon').set(auth(admin.token)).send({ name: 'Neon', tier: 'pro', style: { textColor: 'pink' } }).expect(400);
    const ok = await ctx.http.put('/v1/admin/caption-styles/neon').set(auth(admin.token)).send({ name: 'Neon', tier: 'pro', style: { activeColor: '#FF00AA', fontFamily: 'Oswald' } }).expect(200);
    expect(ok.body.style.fontFamily).toBe('Oswald');
    await ctx.http.delete('/v1/admin/caption-styles/dynamic-karaoke').set(auth(admin.token)).expect(403);
    const u = await registerUser(ctx);
    const styles = await ctx.http.get('/v1/caption-styles').set(auth(u.token)).expect(200);
    expect(styles.body.find((s: { id: string }) => s.id === 'neon').locked).toBe(true);
    expect(styles.body.filter((s: { locked: boolean }) => !s.locked).length).toBeGreaterThanOrEqual(3);
  });

  it('runs a voice quality evaluation and ranks voices per language', async () => {
    const admin = await registerUser(ctx, { role: 'ADMIN' });
    const voices = await ctx.prisma.voice.findMany({ where: { language: 'pl', provider: 'elevenlabs', enabled: true }, take: 2 });
    const ev = await ctx.http
      .post('/v1/admin/evaluations')
      .set(auth(admin.token))
      .send({ language: 'pl', text: 'Zażółć gęślą jaźń – 12 maja 2026 r. o godz. 14:30.', voiceIds: voices.map((v) => v.id) })
      .expect(201);
    const done = await waitFor(
      () => ctx.http.get(`/v1/admin/evaluations/${ev.body.id}`).set(auth(admin.token)),
      (r) => r.body.samples.every((s: { status: string }) => s.status === 'COMPLETED' || s.status === 'FAILED'),
    );
    expect(done.body.samples.every((s: { status: string; audioUrl: string }) => s.status === 'COMPLETED' && s.audioUrl)).toBe(true);
    await ctx.http.post(`/v1/admin/evaluations/samples/${done.body.samples[0].id}/rate`).set(auth(admin.token)).send({ score: 5, notes: 'natural' }).expect(201);
    const board = await ctx.http.get('/v1/admin/evaluations/leaderboard/pl').set(auth(admin.token)).expect(200);
    expect(board.body[0].avgScore).toBe(5);
    expect((await ctx.prisma.voice.findUniqueOrThrow({ where: { id: done.body.samples[0].voiceId } })).qualityScore).toBe(5);
  });

  it('shows errors to admins', async () => {
    const admin = await registerUser(ctx, { role: 'ADMIN' });
    await ctx.prisma.errorEvent.create({ data: { source: 'render', code: 'RENDER_FAILED', message: 'boom' } });
    const res = await ctx.http.get('/v1/admin/errors?source=render').set(auth(admin.token)).expect(200);
    expect(res.body.items[0].message).toBe('boom');
  });
});

describe('provider budget', () => {
  it('warns at 80 %, blocks new work at 100 % (once-only alerts) and resumes when raised', async () => {
    const sa = await registerUser(ctx, { role: 'SUPER_ADMIN' });
    const u = await registerUser(ctx);
    const voice = await voiceId(ctx, { language: 'pl', tier: 'basic' });
    const budget = ctx.app.get(ProviderBudgetService);
    const provider = await ctx.prisma.ttsProvider.findUniqueOrThrow({ where: { id: 'elevenlabs' } });
    // simulate spend this month
    await ctx.prisma.ttsJob.create({
      data: { userId: u.id, voiceId: voice, provider: 'elevenlabs', model: 'eleven_multilingual_v2', language: 'pl', text: 'x', settings: {}, dictionary: [], billableChars: 1, credits: 1, status: 'COMPLETED', costUsd: 8.5 },
    });
    budget.invalidate();
    const spent = await budget.spentThisMonth(provider, true);
    expect(spent).toBeGreaterThanOrEqual(8.5);

    // 80 % threshold → warning e-mail to super admins + audit entry
    await ctx.http.patch('/v1/admin/providers/elevenlabs').set(auth(sa.token)).send({ monthlyBudgetUsd: Math.round((spent / 0.85) * 100) / 100 }).expect(200);
    await budget.afterSpend('elevenlabs');
    const warning = [...ctx.mail.outbox].reverse().find((m) => m.to === sa.email);
    expect(warning?.subject).toMatch(/% of the monthly budget used/);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'provider.budget_warning', targetId: 'elevenlabs' } })).toBe(1);
    await budget.afterSpend('elevenlabs');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'provider.budget_warning', targetId: 'elevenlabs' } })).toBe(1);

    // generation still allowed below the cap
    await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send({ text: 'Jeszcze w budżecie.', language: 'pl', voiceId: voice }).expect(201);

    // cap reached → no other provider configured in tests → clear 503, never a silent overspend
    await ctx.http.patch('/v1/admin/providers/elevenlabs').set(auth(sa.token)).send({ monthlyBudgetUsd: Math.floor(spent) - 1 }).expect(200);
    const blocked = await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send({ text: 'Ponad budżet.', language: 'pl', voiceId: voice });
    expect(blocked.status).toBe(503);
    expect(blocked.body.code).toBe('PROVIDER_UNAVAILABLE');
    expect((await ctx.http.get(`/v1/voices/${voice}/sample`).set(auth(u.token))).status).toBe(503);
    const exceededMail = [...ctx.mail.outbox].reverse().find((m) => m.to === sa.email);
    expect(exceededMail?.subject).toMatch(/monthly budget reached/);
    await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send({ text: 'Ponad budżet raz jeszcze.', language: 'pl', voiceId: voice }).expect(503);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'provider.budget_exceeded', targetId: 'elevenlabs' } })).toBe(1);
    expect(await ctx.prisma.errorEvent.count({ where: { source: 'budget', code: 'BUDGET_EXCEEDED' } })).toBe(1);
    // credits were not charged for rejected requests
    const me = await ctx.http.get('/v1/me').set(auth(u.token)).expect(200);
    expect(me.body.usage.creditsReserved + me.body.usage.creditsUsed).toBeLessThan(40);

    const stats = await ctx.http.get('/v1/admin/stats').set(auth(sa.token)).expect(200);
    expect(stats.body.budgets.find((b: { provider: string }) => b.provider === 'elevenlabs').exceeded).toBe(true);
    const providers = await ctx.http.get('/v1/admin/providers').set(auth(sa.token)).expect(200);
    expect(providers.body.find((p: { id: string }) => p.id === 'elevenlabs').month.budgetExceeded).toBe(true);

    // removing the cap resumes generation
    await ctx.http.patch('/v1/admin/providers/elevenlabs').set(auth(sa.token)).send({ monthlyBudgetUsd: null }).expect(200);
    await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send({ text: 'Znowu działa.', language: 'pl', voiceId: voice }).expect(201);
  });
});

describe('GDPR', () => {
  it('exports all personal data', async () => {
    const u = await registerUser(ctx);
    await ctx.http.post('/v1/projects').set(auth(u.token)).send({ title: 'Mój projekt' }).expect(201);
    const res = await ctx.http.get('/v1/me/export').set(auth(u.token)).expect(200);
    expect(res.body.profile.email).toBe(u.email);
    expect(res.body.projects[0].title).toBe('Mój projekt');
    expect(res.body.consents.length).toBe(3);
  });

  it('deletes the account, its files and sessions', async () => {
    const u = await registerUser(ctx);
    const job = await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send({ text: 'Do usunięcia.', language: 'pl', voiceId: await voiceId(ctx, { language: 'pl', tier: 'basic' }) }).expect(201);
    await waitFor(() => ctx.http.get(`/v1/tts/jobs/${job.body.id}`).set(auth(u.token)), (r) => r.body.status === 'COMPLETED');
    const userDir = resolve(process.env.STORAGE_LOCAL_DIR!, `users/${u.id}`);
    expect(existsSync(userDir)).toBe(true);
    await ctx.http.delete('/v1/me').set(auth(u.token)).send({ confirm: 'nope', password: u.password }).expect(400);
    await ctx.http.delete('/v1/me').set(auth(u.token)).send({ confirm: 'DELETE', password: 'wrong-pass1' }).expect(401);
    await ctx.http.delete('/v1/me').set(auth(u.token)).send({ confirm: 'DELETE', password: u.password }).expect(204);
    expect(existsSync(userDir)).toBe(false);
    expect(await ctx.prisma.user.findUnique({ where: { id: u.id } })).toBeNull();
    expect(await ctx.prisma.ttsJob.count({ where: { userId: u.id } })).toBe(0);
    await ctx.http.get('/v1/me').set(auth(u.token)).expect(401);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'user.self_delete', targetId: u.id } })).toBe(1);
  });
});

describe('retention', () => {
  it('deletes generated files after the plan retention period', async () => {
    const u = await registerUser(ctx);
    const job = await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send({ text: 'Stare nagranie.', language: 'pl', voiceId: await voiceId(ctx, { language: 'pl', tier: 'basic' }) }).expect(201);
    await waitFor(() => ctx.http.get(`/v1/tts/jobs/${job.body.id}`).set(auth(u.token)), (r) => r.body.status === 'COMPLETED');
    await ctx.prisma.ttsJob.update({ where: { id: job.body.id }, data: { createdAt: new Date(Date.now() - 30 * 86400_000) } });
    const result = await ctx.app.get(RetentionService).run();
    expect(result.audio).toBeGreaterThanOrEqual(1);
    const after = await ctx.http.get(`/v1/tts/jobs/${job.body.id}`).set(auth(u.token)).expect(200);
    expect(after.body.expired).toBe(true);
    expect(after.body.audioUrl).toBeNull();
  });
});

describe('health', () => {
  it('is public and reports dependencies', async () => {
    const res = await ctx.http.get('/v1/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'ok', redis: 'ok', ffmpeg: 'ok' });
  });
});
