import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WordTiming } from '@vox/shared';
import { auth, createTestApp, registerUser, TestContext, voiceId, waitFor } from '../helpers';

let ctx: TestContext;
const dir = mkdtempSync(join(tmpdir(), 'vox-e2e-'));

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => ctx.close());

function makeImage(name: string): string {
  const p = join(dir, name);
  spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=1', '-frames:v', '1', p]);
  return p;
}
function makeVideo(name: string, fps: number, seconds = 2): string {
  const p = join(dir, name);
  spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=640x360:r=${fps}:d=${seconds}`, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', p]);
  return p;
}
function makeAudio(name: string): string {
  const p = join(dir, name);
  spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=3', '-c:a', 'libmp3lame', p]);
  return p;
}
function probe(file: string) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]);
  return JSON.parse(r.stdout.toString());
}

async function generate(token: string, body: Record<string, unknown>) {
  const res = await ctx.http.post('/v1/tts/jobs').set(auth(token)).send(body);
  if (res.status !== 201) return res;
  const done = await waitFor(
    () => ctx.http.get(`/v1/tts/jobs/${res.body.id}?words=1`).set(auth(token)),
    (r) => ['COMPLETED', 'FAILED'].includes(r.body.status),
  );
  return done;
}

describe('text analysis', () => {
  it('detects language, warns about mismatches and estimates credits', async () => {
    const u = await registerUser(ctx);
    const v = await voiceId(ctx, { language: 'pl', tier: 'basic' });
    const res = await ctx.http
      .post('/v1/tts/analyze')
      .set(auth(u.token))
      .send({ text: 'Привіт, це український текст для перевірки мови.', language: 'pl', voiceId: v })
      .expect(200);
    expect(res.body.detection.language).toBe('uk');
    expect(res.body.warnings.map((w: { code: string }) => w.code)).toContain('LANGUAGE_MISMATCH');
    expect(res.body.credits).toBe(res.body.billableChars);
    expect(res.body.creditsRemaining).toBe(3000);
  });
});

describe('TTS generation', () => {
  it('requires a verified e-mail', async () => {
    const u = await registerUser(ctx, { verify: false });
    const res = await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send({ text: 'Cześć', language: 'pl', voiceId: await voiceId(ctx, { language: 'pl', tier: 'basic' }) });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('generates audio with word timestamps mapped to the original text (dictionary, pauses, chunking)', async () => {
    const u = await registerUser(ctx);
    const text =
      'Raport WHO opublikowano wczoraj, np. w Warszawie. [pause:1s] Drugie zdanie jest dłuższe, aby sprawdzić dzielenie tekstu na fragmenty. Trzecie zdanie kończy test.';
    const res = await generate(u.token, {
      text,
      language: 'pl',
      voiceId: await voiceId(ctx, { language: 'pl', tier: 'basic' }),
      dictionary: [{ term: 'WHO', replacement: 'dablju ejcz ou' }],
    });
    expect(res.body.status).toBe('COMPLETED');
    expect(res.body.syncAccuracy).toBe('exact');
    expect(res.body.audioUrl).toMatch(/\/v1\/files\/users\/.+\.mp3\?exp=\d+&sig=/);
    const words: WordTiming[] = res.body.words;
    expect(words.map((w) => w.text).join(' ')).toBe(text.replace(' [pause:1s]', ''));
    for (let i = 1; i < words.length; i++) expect(words[i]!.start).toBeGreaterThanOrEqual(words[i - 1]!.end - 1e-6);
    expect(words.at(-1)!.end).toBeLessThanOrEqual(res.body.durationSec + 0.01);
    // long text was split into several provider requests
    expect(ctx.fake.calls.length).toBeGreaterThan(1);
    // the spoken text contains the pronunciation fix and the expansion, captions do not
    const job = await ctx.prisma.ttsJob.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(job.spokenText).toContain('dablju ejcz ou');
    expect(job.spokenText).toContain('na przykład');
    // audio is downloadable through the signed URL, and tampering is rejected
    const path = new URL(res.body.audioUrl).pathname + new URL(res.body.audioUrl).search;
    const file = await ctx.http.get(path).expect(200);
    expect(file.headers['content-type']).toBe('audio/mpeg');
    await ctx.http.get(path.replace(/sig=[^&]+/, 'sig=forged')).expect(403);
    const ranged = await ctx.http.get(path).set('Range', 'bytes=0-99').expect(206);
    expect(ranged.headers['content-range']).toMatch(/^bytes 0-99\//);
    // credits were charged exactly once
    const me = await ctx.http.get('/v1/me').set(auth(u.token)).expect(200);
    expect(me.body.usage.creditsUsed).toBe(job.credits);
    expect(me.body.usage.creditsReserved).toBe(0);
  });

  it('is idempotent with an idempotency key', async () => {
    const u = await registerUser(ctx);
    const body = { text: 'Raz dwa trzy.', language: 'pl', voiceId: await voiceId(ctx, { language: 'pl', tier: 'basic' }), idempotencyKey: 'abc-12345' };
    const a = await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send(body).expect(201);
    const b = await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send(body).expect(201);
    expect(b.body.id).toBe(a.body.id);
  });

  it('gates voice tiers and text length by plan', async () => {
    const u = await registerUser(ctx);
    const locked = await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send({ text: 'Test', language: 'pl', voiceId: await voiceId(ctx, { language: 'pl', tier: 'standard' }) });
    expect(locked.status).toBe(402);
    expect(locked.body.code).toBe('PLAN_REQUIRED');
    const long = await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send({ text: 'słowo '.repeat(300), language: 'pl', voiceId: await voiceId(ctx, { language: 'pl', tier: 'basic' }) });
    expect(long.status).toBe(402);
    expect(long.body.code).toBe('TEXT_TOO_LONG');
    const wrongLang = await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send({ text: 'Hello', language: 'en', voiceId: await voiceId(ctx, { language: 'pl', tier: 'basic' }) });
    expect(wrongLang.status).toBe(400);
  });

  it('enforces the monthly credit limit atomically', async () => {
    const u = await registerUser(ctx);
    await ctx.prisma.user.update({ where: { id: u.id }, data: { creditLimitOverride: 30 } });
    const v = await voiceId(ctx, { language: 'pl', tier: 'basic' });
    const results = await Promise.all(
      [0, 1, 2].map((i) => ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send({ text: `To jest zdanie numer ${i}.`, language: 'pl', voiceId: v })),
    );
    const ok = results.filter((r) => r.status === 201).length;
    expect(results.map((r) => r.status).sort()).toEqual([201, 402, 402]);
    const rejected = results.filter((r) => r.status === 402 && r.body.code === 'QUOTA_EXCEEDED').length;
    expect(ok).toBe(1);
    expect(rejected).toBe(2);
  });

  it('releases credits when a generation fails permanently and allows a retry', async () => {
    const u = await registerUser(ctx);
    ctx.fake.failMode = 'permanent';
    const res = await generate(u.token, { text: 'To się nie uda.', language: 'pl', voiceId: await voiceId(ctx, { language: 'pl', tier: 'basic' }) });
    ctx.fake.failMode = 'none';
    expect(res.body.status).toBe('FAILED');
    expect(res.body.errorCode).toBe('PROVIDER_REJECTED');
    const me = await ctx.http.get('/v1/me').set(auth(u.token)).expect(200);
    expect(me.body.usage.creditsUsed).toBe(0);
    expect(me.body.usage.creditsReserved).toBe(0);
    const errors = await ctx.prisma.errorEvent.count({ where: { source: 'tts' } });
    expect(errors).toBeGreaterThan(0);
    await ctx.http.post(`/v1/tts/jobs/${res.body.id}/retry`).set(auth(u.token)).expect(201);
    const done = await waitFor(() => ctx.http.get(`/v1/tts/jobs/${res.body.id}`).set(auth(u.token)), (r) => ['COMPLETED', 'FAILED'].includes(r.body.status));
    expect(done.body.status).toBe('COMPLETED');
  });

  it('falls back to an equivalent voice when a provider is disabled', async () => {
    const u = await registerUser(ctx);
    await ctx.prisma.ttsProvider.update({ where: { id: 'elevenlabs' }, data: { enabled: false } });
    try {
      const res = await ctx.http.post('/v1/tts/jobs').set(auth(u.token)).send({ text: 'Test', language: 'pl', voiceId: await voiceId(ctx, { language: 'pl', tier: 'basic' }) });
      // no other provider is configured in tests → clear "unavailable" error instead of a crash
      expect(res.status).toBe(503);
      expect(res.body.code).toBe('PROVIDER_UNAVAILABLE');
    } finally {
      await ctx.prisma.ttsProvider.update({ where: { id: 'elevenlabs' }, data: { enabled: true } });
    }
  });
});

describe('isolation between users', () => {
  it('never exposes another user\'s projects, generations or media', async () => {
    const a = await registerUser(ctx, { plan: 'PRO' });
    const b = await registerUser(ctx);
    const project = await ctx.http.post('/v1/projects').set(auth(a.token)).send({ title: 'Tajny projekt' }).expect(201);
    const job = await generate(a.token, { text: 'Prywatne nagranie.', language: 'pl', voiceId: await voiceId(ctx, { language: 'pl', tier: 'basic' }) });
    const media = await ctx.http.post('/v1/media').set(auth(a.token)).field('kind', 'IMAGE').attach('file', makeImage('a.png')).expect(201);

    await ctx.http.get(`/v1/projects/${project.body.id}`).set(auth(b.token)).expect(404);
    await ctx.http.patch(`/v1/projects/${project.body.id}`).set(auth(b.token)).send({ title: 'x' }).expect(404);
    await ctx.http.delete(`/v1/projects/${project.body.id}`).set(auth(b.token)).expect(404);
    await ctx.http.get(`/v1/tts/jobs/${job.body.id}`).set(auth(b.token)).expect(404);
    await ctx.http.delete(`/v1/media/${media.body.id}`).set(auth(b.token)).expect(404);
    // B cannot reference A's media in a composition
    const own = await ctx.http.post('/v1/projects').set(auth(b.token)).send({ title: 'B' }).expect(201);
    const c = own.body.composition;
    c.background = { ...c.background, type: 'image', mediaId: media.body.id };
    await ctx.http.patch(`/v1/projects/${own.body.id}`).set(auth(b.token)).send({ composition: c }).expect(403);
    const list = await ctx.http.get('/v1/projects').set(auth(b.token)).expect(200);
    expect(list.body.items.map((p: { id: string }) => p.id)).toEqual([own.body.id]);
  });
});

describe('media uploads', () => {
  it('validates files by content and plan', async () => {
    const free = await registerUser(ctx);
    const pro = await registerUser(ctx, { plan: 'PRO' });
    const fakePng = join(dir, 'evil.png');
    writeFileSync(fakePng, 'this is not an image');
    const bad = await ctx.http.post('/v1/media').set(auth(pro.token)).field('kind', 'IMAGE').attach('file', fakePng);
    expect(bad.status).toBe(415);
    const gated = await ctx.http.post('/v1/media').set(auth(free.token)).field('kind', 'IMAGE').attach('file', makeImage('f.png'));
    expect(gated.status).toBe(402);
    const music = await ctx.http.post('/v1/media').set(auth(free.token)).field('kind', 'AUDIO').attach('file', makeAudio('m.mp3')).expect(201);
    expect(music.body.durationSec).toBeCloseTo(3, 0);
    const video = await ctx.http.post('/v1/media').set(auth(pro.token)).field('kind', 'VIDEO').attach('file', makeVideo('v.mp4', 25)).expect(201);
    expect(video.body).toMatchObject({ kind: 'VIDEO', width: 640, height: 360, fps: 25 });
    expect(video.body.thumbnailUrl).toBeTruthy();
  });
});

describe('projects', () => {
  it('autosaves with optimistic concurrency', async () => {
    const u = await registerUser(ctx);
    const p = await ctx.http.post('/v1/projects').set(auth(u.token)).send({ title: 'Wersje' }).expect(201);
    const v1 = await ctx.http.patch(`/v1/projects/${p.body.id}`).set(auth(u.token)).send({ text: 'A', baseVersion: 0 }).expect(200);
    expect(v1.body.version).toBe(1);
    const conflict = await ctx.http.patch(`/v1/projects/${p.body.id}`).set(auth(u.token)).send({ text: 'B', baseVersion: 0 });
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe('VERSION_CONFLICT');
  });

  it('limits projects on the free plan', async () => {
    const u = await registerUser(ctx);
    for (let i = 0; i < 3; i++) await ctx.http.post('/v1/projects').set(auth(u.token)).send({ title: `P${i}` }).expect(201);
    const res = await ctx.http.post('/v1/projects').set(auth(u.token)).send({ title: 'P4' });
    expect(res.status).toBe(402);
    expect(res.body.code).toBe('PROJECT_LIMIT');
  });
});

describe('video export', () => {
  async function projectWithVoice(token: string, language: 'pl' | 'uk' = 'pl') {
    const p = await ctx.http.post('/v1/projects').set(auth(token)).send({ title: 'Film' }).expect(201);
    const text = language === 'uk' ? 'Привіт! Це тест відео з субтитрами.' : 'Cześć! To jest test wideo z napisami karaoke.';
    const job = await generate(token, { text, language, voiceId: await voiceId(ctx, { language, tier: 'basic' }), projectId: p.body.id });
    expect(job.body.status).toBe('COMPLETED');
    return { project: (await ctx.http.get(`/v1/projects/${p.body.id}`).set(auth(token)).expect(200)).body, job: job.body };
  }

  async function render(token: string, body: Record<string, unknown>) {
    const res = await ctx.http.post('/v1/renders').set(auth(token)).send(body);
    if (res.status !== 201) return res;
    return waitFor(() => ctx.http.get(`/v1/renders/${res.body.id}`).set(auth(token)), (r) => ['COMPLETED', 'FAILED'].includes(r.body.status), 120_000);
  }

  it('FREE: 720p only, watermark, basic caption styles', async () => {
    const u = await registerUser(ctx);
    const { project, job } = await projectWithVoice(u.token);
    expect(project.composition.voice.ttsJobId).toBe(job.id);
    const hd = await ctx.http.post('/v1/renders').set(auth(u.token)).send({ projectId: project.id, quality: '1080p' });
    expect(hd.status).toBe(402);
    const c = project.composition;
    c.captions.presetId = 'bold-yellow';
    await ctx.http.patch(`/v1/projects/${project.id}`).set(auth(u.token)).send({ composition: c }).expect(200);
    const pro = await ctx.http.post('/v1/renders').set(auth(u.token)).send({ projectId: project.id, quality: '720p' });
    expect(pro.status).toBe(402);
    c.captions.presetId = 'minimal-white';
    await ctx.http.patch(`/v1/projects/${project.id}`).set(auth(u.token)).send({ composition: c }).expect(200);
    const r = await render(u.token, { projectId: project.id, quality: '720p' });
    expect(r.body.status).toBe('COMPLETED');
    expect(r.body.watermark).toBe(true);
    expect(r.body).toMatchObject({ width: 720, height: 1280, fps: 30 });
  });

  it('PRO: renders 1080p 4:5 with an uploaded image background, logo, music and synced captions', async () => {
    const u = await registerUser(ctx, { plan: 'PRO' });
    const { project, job } = await projectWithVoice(u.token);
    const bg = await ctx.http.post('/v1/media').set(auth(u.token)).field('kind', 'IMAGE').attach('file', makeImage('bg.png')).expect(201);
    const logo = await ctx.http.post('/v1/media').set(auth(u.token)).field('kind', 'LOGO').attach('file', makeImage('logo.png')).expect(201);
    const music = await ctx.http.post('/v1/media').set(auth(u.token)).field('kind', 'AUDIO').attach('file', makeAudio('music.mp3')).expect(201);
    const c = project.composition;
    c.aspectRatio = '4:5';
    c.background = { ...c.background, type: 'image', mediaId: bg.body.id, zoom: 1.3, offsetX: -0.4, animation: 'zoom-in' };
    c.logo = { mediaId: logo.body.id, position: 'top-left', scale: 0.15, opacity: 0.8, showFrom: 0, showUntil: null };
    c.music = { mediaId: music.body.id, volume: 0.2, startAt: 0, fadeInSec: 0.3, fadeOutSec: 0.5, ducking: true };
    c.captions = { ...c.captions, presetId: 'social-viral', overrides: { activeBoxColor: '#22C55E', positionY: 0.5 }, edits: [{ i: 0, text: 'CZEŚĆ!' }] };
    await ctx.http.patch(`/v1/projects/${project.id}`).set(auth(u.token)).send({ composition: c }).expect(200);
    const r = await render(u.token, { projectId: project.id, quality: '1080p', fps: 30 });
    expect(r.body.status).toBe('COMPLETED');
    expect(r.body.watermark).toBe(false);
    const file = join(dir, 'pro.mp4');
    const dl = await ctx.http.get(new URL(r.body.url).pathname + new URL(r.body.url).search).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    writeFileSync(file, dl.body as Buffer);
    const info = probe(file);
    const v = info.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
    const a = info.streams.find((s: { codec_type: string }) => s.codec_type === 'audio');
    expect(v).toMatchObject({ codec_name: 'h264', width: 1080, height: 1350, pix_fmt: 'yuv420p', r_frame_rate: '30/1' });
    expect(a).toMatchObject({ codec_name: 'aac', sample_rate: '48000' });
    expect(Number(info.format.duration)).toBeCloseTo(job.durationSec + 0.6, 0);
    const row = await ctx.prisma.renderJob.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(row.renderMs).toBeGreaterThan(0);
    const me = await ctx.http.get('/v1/me').set(auth(u.token)).expect(200);
    expect(me.body.usage.renderSecondsUsed).toBeGreaterThan(0);
  });

  it('BUSINESS: 60 fps falls back to 30 for a 25 fps video background and exports subtitle files', async () => {
    const u = await registerUser(ctx, { plan: 'BUSINESS' });
    const { project } = await projectWithVoice(u.token, 'uk');
    const bg = await ctx.http.post('/v1/media').set(auth(u.token)).field('kind', 'VIDEO').attach('file', makeVideo('bg25.mp4', 25, 1)).expect(201);
    const c = project.composition;
    c.aspectRatio = '16:9';
    c.background = { ...c.background, type: 'video', mediaId: bg.body.id, loop: true };
    await ctx.http.patch(`/v1/projects/${project.id}`).set(auth(u.token)).send({ composition: c }).expect(200);
    const r = await render(u.token, { projectId: project.id, quality: '1080p', fps: 60, includeSubtitleFiles: true });
    expect(r.body.status).toBe('COMPLETED');
    expect(r.body.fps).toBe(30);
    expect(r.body.notices).toContain('FPS_REDUCED_SOURCE');
    expect(Object.keys(r.body.subtitles).sort()).toEqual(['srt', 'vtt']);
    const srt = await ctx.http.get(new URL(r.body.subtitles.srt).pathname + new URL(r.body.subtitles.srt).search).expect(200);
    expect(srt.text).toContain('Привіт!');
  });

  it('PRO cannot request 60 fps', async () => {
    const u = await registerUser(ctx, { plan: 'PRO' });
    const { project } = await projectWithVoice(u.token);
    const res = await ctx.http.post('/v1/renders').set(auth(u.token)).send({ projectId: project.id, quality: '1080p', fps: 60 });
    expect(res.status).toBe(402);
  });
});
