import { Inject, Injectable } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import { extname, join } from 'node:path';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { StorageKeys, StorageService } from '../storage/storage.service';
import { FfmpegService, ProbeResult } from '../ffmpeg/ffmpeg.service';
import { AuthUser } from '../common/decorators';
import { AppError, Errors } from '../common/errors';
import type { MediaAsset, MediaKind } from '../generated/prisma/client';

export interface MediaDto {
  id: string;
  kind: MediaKind;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  fps: number | null;
  originalName: string | null;
  url: string;
  thumbnailUrl: string | null;
  createdAt: string;
}

const MAX_VIDEO_SEC = 15 * 60;
const MAX_AUDIO_SEC = 30 * 60;

@Injectable()
export class MediaService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly storage: StorageService,
    private readonly ffmpeg: FfmpegService,
  ) {}

  async toDto(m: MediaAsset): Promise<MediaDto> {
    return {
      id: m.id,
      kind: m.kind,
      mimeType: m.mimeType,
      sizeBytes: m.sizeBytes,
      width: m.width,
      height: m.height,
      durationSec: m.durationSec,
      fps: m.fps,
      originalName: m.originalName,
      url: await this.storage.signedUrl(m.storageKey),
      thumbnailUrl: m.thumbnailKey ? await this.storage.signedUrl(m.thumbnailKey) : null,
      createdAt: m.createdAt.toISOString(),
    };
  }

  /** Validates an uploaded file with ffprobe (never trusting the client MIME type) and stores it. */
  async ingest(
    file: { path: string; originalname: string; size: number },
    kind: MediaKind,
    owner: { userId: string | null; isLibrary: boolean; maxBytes: number },
  ): Promise<MediaAsset> {
    try {
      if (file.size > owner.maxBytes) {
        throw new AppError('FILE_TOO_LARGE', `File exceeds ${Math.round(owner.maxBytes / 1024 / 1024)} MB`, 413);
      }
      let probe: ProbeResult;
      try {
        probe = await this.ffmpeg.probe(file.path);
      } catch {
        throw new AppError('UNSUPPORTED_MEDIA', 'This file type is not supported', 415);
      }
      const { mime, ext } = classify(kind, probe);
      if (kind === 'VIDEO' && (probe.durationSec ?? 0) > MAX_VIDEO_SEC) throw new AppError('MEDIA_TOO_LONG', 'Video must be shorter than 15 minutes', 422);
      if (kind === 'AUDIO' && (probe.durationSec ?? 0) > MAX_AUDIO_SEC) throw new AppError('MEDIA_TOO_LONG', 'Audio must be shorter than 30 minutes', 422);

      const asset = await this.prisma.mediaAsset.create({
        data: {
          userId: owner.userId,
          kind,
          storageKey: 'pending',
          mimeType: mime,
          sizeBytes: file.size,
          width: probe.video?.width ?? null,
          height: probe.video?.height ?? null,
          durationSec: kind === 'IMAGE' || kind === 'LOGO' || kind === 'AVATAR' ? null : probe.durationSec,
          fps: kind === 'VIDEO' ? probe.video?.fps ?? null : null,
          originalName: file.originalname?.slice(0, 200) || null,
          isLibrary: owner.isLibrary,
        },
      });
      const key = owner.isLibrary ? StorageKeys.library(asset.id, ext) : StorageKeys.media(owner.userId!, asset.id, ext);
      await this.storage.putFile(key, file.path, mime);
      let thumbKey: string | null = null;
      if (kind === 'IMAGE' || kind === 'VIDEO') {
        const thumb = `${file.path}.thumb.jpg`;
        try {
          if (kind === 'IMAGE') await this.ffmpeg.imageThumbnail(file.path, thumb);
          else await this.ffmpeg.videoThumbnail(file.path, thumb, Math.min(1, (probe.durationSec ?? 0) / 2));
          thumbKey = owner.isLibrary ? StorageKeys.libraryThumb(asset.id) : StorageKeys.mediaThumb(owner.userId!, asset.id);
          await this.storage.putFile(thumbKey, thumb, 'image/jpeg');
        } finally {
          await fs.rm(thumb, { force: true });
        }
      }
      return this.prisma.mediaAsset.update({ where: { id: asset.id }, data: { storageKey: key, thumbnailKey: thumbKey } });
    } finally {
      await fs.rm(file.path, { force: true });
    }
  }

  async upload(user: AuthUser, file: { path: string; originalname: string; size: number } | undefined, kind: MediaKind): Promise<MediaDto> {
    if (!file) throw Errors.validation({ file: 'File is required' }, 'File is required');
    const ent = await this.plans.entitlements(user.id);
    if ((kind === 'IMAGE' || kind === 'VIDEO') && !ent.plan.customBackgrounds) {
      await fs.rm(file.path, { force: true });
      throw Errors.planRequired('Custom backgrounds');
    }
    const asset = await this.ingest(file, kind, { userId: user.id, isLibrary: false, maxBytes: ent.plan.maxUploadMb * 1024 * 1024 });
    return this.toDto(asset);
  }

  async list(user: AuthUser, kind?: MediaKind) {
    const rows = await this.prisma.mediaAsset.findMany({
      where: { userId: user.id, isLibrary: false, ...(kind ? { kind } : { kind: { not: 'AVATAR' } }) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return Promise.all(rows.map((r) => this.toDto(r)));
  }

  async remove(user: AuthUser, id: string): Promise<void> {
    const m = await this.prisma.mediaAsset.findFirst({ where: { id, userId: user.id, isLibrary: false } });
    if (!m) throw Errors.notFound('Media');
    await this.storage.delete(m.storageKey);
    await this.storage.delete(m.thumbnailKey);
    await this.prisma.mediaAsset.delete({ where: { id } });
  }

  uploadTmpDir(): string {
    return join(this.env.RENDER_TMP_DIR, 'uploads');
  }
}

function classify(kind: MediaKind, p: ProbeResult): { mime: string; ext: string } {
  const fmt = p.formatName;
  if (kind === 'IMAGE' || kind === 'LOGO' || kind === 'AVATAR') {
    if (!p.video || !p.isImage) throw new AppError('UNSUPPORTED_MEDIA', 'Please upload a JPG, PNG or WEBP image', 415);
    const c = p.video.codec;
    if (c === 'png') return { mime: 'image/png', ext: 'png' };
    if (c === 'webp') return { mime: 'image/webp', ext: 'webp' };
    if (c === 'mjpeg') return { mime: 'image/jpeg', ext: 'jpg' };
    throw new AppError('UNSUPPORTED_MEDIA', 'Please upload a JPG, PNG or WEBP image', 415);
  }
  if (kind === 'VIDEO') {
    if (!p.video || p.isImage || !p.durationSec) throw new AppError('UNSUPPORTED_MEDIA', 'Please upload an MP4, MOV or WEBM video', 415);
    if (fmt.includes('mp4') || fmt.includes('mov')) return { mime: 'video/mp4', ext: 'mp4' };
    if (fmt.includes('webm') || fmt.includes('matroska')) return { mime: 'video/webm', ext: 'webm' };
    throw new AppError('UNSUPPORTED_MEDIA', 'Please upload an MP4, MOV or WEBM video', 415);
  }
  if (kind === 'AUDIO') {
    // audio files may embed cover art (an image stream) – that is fine
    if (!p.audio || (p.video && !['mjpeg', 'png'].includes(p.video.codec))) {
      throw new AppError('UNSUPPORTED_MEDIA', 'Please upload an MP3, M4A, AAC or WAV file', 415);
    }
    if (fmt.includes('mp3')) return { mime: 'audio/mpeg', ext: 'mp3' };
    if (fmt.includes('wav')) return { mime: 'audio/wav', ext: 'wav' };
    if (fmt.includes('mp4') || fmt.includes('m4a') || fmt.includes('aac')) return { mime: 'audio/mp4', ext: 'm4a' };
    if (fmt.includes('ogg')) return { mime: 'audio/ogg', ext: 'ogg' };
    throw new AppError('UNSUPPORTED_MEDIA', 'Please upload an MP3, M4A, AAC or WAV file', 415);
  }
  throw new AppError('UNSUPPORTED_MEDIA', 'Unsupported media kind', 415);
}

export function extOf(name: string): string {
  return extname(name).slice(1).toLowerCase();
}
