import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { promises as fs } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  applyWordEdits,
  buildAss,
  buildCaptionPages,
  buildSrt,
  buildVtt,
  CAPTION_PRESETS,
  captionStyleSchema,
  resolveCaptionStyle,
  videoCompositionSchema,
  WordTiming,
} from '@vox/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { StorageKeys, StorageService } from '../storage/storage.service';
import { FfmpegService } from '../ffmpeg/ffmpeg.service';
import { PushService } from '../notifications/push.service';
import { ErrorReporter } from '../errors/error-reporter.service';
import { QUEUES } from '../queue/queues';
import { buildRenderArgs, RenderSpec } from './ffmpeg-command';
import { FontRegistry } from './font-registry';

const MSG: Record<string, { ok: [string, string]; fail: [string, string] }> = {
  pl: { ok: ['Film gotowy 🎬', 'Twój film został wyeksportowany.'], fail: ['Eksport nie powiódł się', 'Otwórz aplikację, aby spróbować ponownie.'] },
  uk: { ok: ['Відео готове 🎬', 'Ваше відео експортовано.'], fail: ['Експорт не вдався', 'Відкрийте застосунок, щоб спробувати ще раз.'] },
  en: { ok: ['Video ready 🎬', 'Your video has been exported.'], fail: ['Export failed', 'Open the app to try again.'] },
};

@Processor(QUEUES.render, { concurrency: Number(process.env.RENDER_CONCURRENCY ?? 1), lockDuration: 120_000 })
export class RenderProcessor extends WorkerHost {
  private readonly logger = new Logger(RenderProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly storage: StorageService,
    private readonly ffmpeg: FfmpegService,
    private readonly fonts: FontRegistry,
    private readonly push: PushService,
    private readonly reporter: ErrorReporter,
  ) {
    super();
  }

  async process(job: Job<{ renderId: string }>): Promise<void> {
    const render = await this.prisma.renderJob.findUnique({ where: { id: job.data.renderId } });
    if (!render || render.status === 'CANCELED' || render.status === 'COMPLETED') return;
    await this.prisma.renderJob.update({ where: { id: render.id }, data: { status: 'PROCESSING', progress: 1, startedAt: new Date(), attempts: { increment: 1 } } });
    const work = resolve(process.env.RENDER_TMP_DIR ?? './tmp', `render-${render.id}-${randomUUID().slice(0, 8)}`);
    await fs.mkdir(work, { recursive: true });
    const started = Date.now();
    try {
      await this.fonts.ensure();
      const c = videoCompositionSchema.parse(render.composition);
      const tts = await this.prisma.ttsJob.findUniqueOrThrow({ where: { id: render.ttsJobId } });
      if (!tts.audioKey) throw new Error('Voice-over audio is missing');
      const voicePath = join(work, 'voice.mp3');
      await this.storage.downloadTo(tts.audioKey, voicePath);
      const voiceDuration = tts.durationSec ?? (await this.ffmpeg.durationOf(voicePath));
      const D = c.voice.delaySec + voiceDuration + c.padEndSec;

      // Background
      let background: RenderSpec['background'] = { type: 'color', color: c.background.color };
      const bgMediaId =
        c.background.type === 'library' && c.background.libraryId
          ? (await this.prisma.backgroundItem.findUnique({ where: { id: c.background.libraryId } }))?.mediaId
          : c.background.type === 'image' || c.background.type === 'video'
            ? c.background.mediaId
            : null;
      if (bgMediaId) {
        const media = await this.prisma.mediaAsset.findUniqueOrThrow({ where: { id: bgMediaId } });
        if (media.userId && media.userId !== render.userId) throw new Error('Background media does not belong to the user');
        const p = join(work, `bg.${media.storageKey.split('.').pop()}`);
        await this.storage.downloadTo(media.storageKey, p);
        background =
          media.kind === 'VIDEO'
            ? { type: 'video', path: p, width: media.width ?? 1080, height: media.height ?? 1920, durationSec: media.durationSec ?? D }
            : { type: 'image', path: p, width: media.width ?? 1080, height: media.height ?? 1920 };
      }

      const fetchOwned = async (mediaId: string | undefined | null, name: string) => {
        if (!mediaId) return null;
        const m = await this.prisma.mediaAsset.findUnique({ where: { id: mediaId } });
        if (!m || (m.userId && m.userId !== render.userId)) return null;
        const p = join(work, `${name}.${m.storageKey.split('.').pop()}`);
        await this.storage.downloadTo(m.storageKey, p);
        return p;
      };
      const musicPath = await fetchOwned(c.music?.mediaId, 'music');
      const logoPath = await fetchOwned(c.logo?.mediaId, 'logo');

      // Captions from the real word timestamps (+ user edits from the Subtitle Editor)
      let assPath: string | null = null;
      let pagesForExport: ReturnType<typeof buildCaptionPages> | null = null;
      let words: WordTiming[] = [];
      if (c.captions.enabled && Array.isArray(tts.wordTimings)) {
        words = applyWordEdits(tts.wordTimings as unknown as WordTiming[], c.captions.edits).map((w) => ({
          ...w,
          start: w.start + c.voice.delaySec,
          end: w.end + c.voice.delaySec,
        }));
        const presetRow = await this.prisma.captionPreset.findUnique({ where: { id: c.captions.presetId } });
        const baseStyle = presetRow
          ? captionStyleSchema.parse({ ...CAPTION_PRESETS[0]!.style, ...(presetRow.style as object) })
          : (CAPTION_PRESETS.find((p) => p.id === c.captions.presetId) ?? CAPTION_PRESETS[0]!).style;
        const style = resolveCaptionStyle(baseStyle, c.captions.overrides);
        const pages = buildCaptionPages(words, style, render.width, render.height);
        pagesForExport = pages;
        assPath = join(work, 'captions.ass');
        await fs.writeFile(assPath, buildAss({ width: render.width, height: render.height, style, pages, words }), 'utf8');
      }

      const outputPath = join(work, 'output.mp4');
      const args = buildRenderArgs({
        width: render.width,
        height: render.height,
        fps: render.fps,
        durationSec: D,
        composition: c,
        background,
        voicePath,
        voiceDurationSec: voiceDuration,
        musicPath,
        logoPath,
        assPath,
        fontsDir: this.fonts.dir,
        watermark: render.watermark ? { text: 'Made with VOX STUDIO AI', fontFile: this.fonts.watermarkFont } : null,
        outputPath,
      });
      let last = 0;
      await this.ffmpeg.run(args, {
        durationSec: D,
        timeoutMs: Math.max(10 * 60_000, D * 20_000),
        onProgress: (fr) => {
          const p = Math.min(95, Math.round(5 + fr * 88));
          if (p - last >= 3) {
            last = p;
            void this.prisma.renderJob.update({ where: { id: render.id }, data: { progress: p } }).catch(() => undefined);
            void job.updateProgress(p).catch(() => undefined);
          }
        },
      });

      const thumbPath = join(work, 'thumb.jpg');
      await this.ffmpeg.videoThumbnail(outputPath, thumbPath, Math.min(1.5, D / 2), 540);
      const probe = await this.ffmpeg.probe(outputPath);
      const outKey = StorageKeys.render(render.userId, render.id);
      const thumbKey = StorageKeys.renderThumb(render.userId, render.id);
      await this.storage.putFile(outKey, outputPath, 'video/mp4');
      await this.storage.putFile(thumbKey, thumbPath, 'image/jpeg');
      const subtitleKeys: Record<string, string> = {};
      if (render.includeSubtitleFiles && pagesForExport) {
        for (const [ext, content] of [
          ['srt', buildSrt(pagesForExport, words)],
          ['vtt', buildVtt(pagesForExport, words)],
        ] as const) {
          const key = StorageKeys.renderSubtitle(render.userId, render.id, ext);
          await this.storage.putBuffer(key, Buffer.from(content, 'utf8'), ext === 'srt' ? 'application/x-subrip' : 'text/vtt');
          subtitleKeys[ext] = key;
        }
      }
      await this.prisma.renderJob.update({
        where: { id: render.id },
        data: {
          status: 'COMPLETED',
          progress: 100,
          outputKey: outKey,
          thumbnailKey: thumbKey,
          subtitleKeys,
          durationSec: probe.durationSec,
          sizeBytes: probe.sizeBytes,
          renderMs: Date.now() - started,
          completedAt: new Date(),
          errorCode: null,
          errorMessage: null,
        },
      });
      await this.plans.addRenderSeconds(render.userId, probe.durationSec ?? D);
      const project = await this.prisma.project.findUnique({ where: { id: render.projectId } });
      if (project) {
        const projectThumb = `users/${render.userId}/projects/${project.id}.jpg`;
        await this.storage.putFile(projectThumb, thumbPath, 'image/jpeg');
        await this.prisma.project.update({ where: { id: project.id }, data: { thumbnailKey: projectThumb } });
      }
      await this.notify(render.userId, render.id, true);
    } catch (e) {
      const willRetry = job.attemptsMade + 1 < (job.opts.attempts ?? 1);
      await this.prisma.renderJob.update({
        where: { id: render.id },
        data: {
          status: willRetry ? 'QUEUED' : 'FAILED',
          errorCode: willRetry ? 'RETRYING' : 'RENDER_FAILED',
          errorMessage: (e as Error).message.slice(0, 500),
        },
      });
      if (!willRetry) {
        await this.reporter.report('render', e, { renderId: render.id }, render.userId);
        await this.notify(render.userId, render.id, false);
      }
      this.logger.error(`Render ${render.id} failed: ${(e as Error).message}`);
      throw e;
    } finally {
      await fs.rm(work, { recursive: true, force: true });
    }
  }

  private async notify(userId: string, renderId: string, ok: boolean) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { appLanguage: true } });
    const m = MSG[user?.appLanguage ?? 'pl'] ?? MSG.pl!;
    const [title, body] = ok ? m.ok : m.fail;
    await this.push.notifyUser(userId, title, body, { type: 'render', renderId, status: ok ? 'COMPLETED' : 'FAILED' });
  }
}
