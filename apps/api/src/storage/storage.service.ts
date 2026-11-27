import { Inject, Injectable, Logger } from '@nestjs/common';
import { createReadStream, createWriteStream, promises as fs } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';
import { hmac, safeEqual } from '../common/crypto';

/**
 * Object storage abstraction. `local` stores files on disk and serves them through the
 * API with HMAC-signed, expiring URLs. `s3` works with any S3-compatible service
 * (AWS S3, Supabase Storage, Cloudflare R2, MinIO). Buckets stay private – clients only ever
 * receive short-lived signed URLs issued after an ownership check.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly s3?: S3Client;
  private readonly localRoot: string;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.localRoot = resolve(env.STORAGE_LOCAL_DIR);
    if (env.STORAGE_DRIVER === 's3') {
      this.s3 = new S3Client({
        region: env.S3_REGION,
        endpoint: env.S3_ENDPOINT,
        forcePathStyle: env.S3_FORCE_PATH_STYLE,
        credentials: { accessKeyId: env.S3_ACCESS_KEY_ID!, secretAccessKey: env.S3_SECRET_ACCESS_KEY! },
      });
    }
  }

  get driver(): 'local' | 's3' {
    return this.env.STORAGE_DRIVER;
  }

  private localPath(key: string): string {
    const p = normalize(join(this.localRoot, key));
    if (!p.startsWith(this.localRoot + '/') && p !== this.localRoot) throw new Error('Invalid storage key');
    return p;
  }

  async putFile(key: string, filePath: string, contentType: string): Promise<void> {
    if (this.s3) {
      const stat = await fs.stat(filePath);
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.env.S3_BUCKET,
          Key: key,
          Body: createReadStream(filePath),
          ContentType: contentType,
          ContentLength: stat.size,
        }),
      );
      return;
    }
    const dest = this.localPath(key);
    await fs.mkdir(dirname(dest), { recursive: true });
    await fs.copyFile(filePath, dest);
  }

  async putBuffer(key: string, body: Buffer, contentType: string): Promise<void> {
    if (this.s3) {
      await this.s3.send(new PutObjectCommand({ Bucket: this.env.S3_BUCKET, Key: key, Body: body, ContentType: contentType }));
      return;
    }
    const dest = this.localPath(key);
    await fs.mkdir(dirname(dest), { recursive: true });
    await fs.writeFile(dest, body);
  }

  async getStream(key: string): Promise<Readable> {
    if (this.s3) {
      const out = await this.s3.send(new GetObjectCommand({ Bucket: this.env.S3_BUCKET, Key: key }));
      return out.Body as Readable;
    }
    return createReadStream(this.localPath(key));
  }

  async downloadTo(key: string, filePath: string): Promise<void> {
    await fs.mkdir(dirname(filePath), { recursive: true });
    if (!this.s3) {
      await fs.copyFile(this.localPath(key), filePath);
      return;
    }
    await pipeline(await this.getStream(key), createWriteStream(filePath));
  }

  async getBuffer(key: string): Promise<Buffer> {
    if (!this.s3) return fs.readFile(this.localPath(key));
    const chunks: Buffer[] = [];
    for await (const c of await this.getStream(key)) chunks.push(Buffer.from(c as Buffer));
    return Buffer.concat(chunks);
  }

  async exists(key: string): Promise<boolean> {
    try {
      if (this.s3) {
        await this.s3.send(new HeadObjectCommand({ Bucket: this.env.S3_BUCKET, Key: key }));
        return true;
      }
      await fs.access(this.localPath(key));
      return true;
    } catch {
      return false;
    }
  }

  async delete(key: string | null | undefined): Promise<void> {
    if (!key) return;
    try {
      if (this.s3) await this.s3.send(new DeleteObjectCommand({ Bucket: this.env.S3_BUCKET, Key: key }));
      else await fs.rm(this.localPath(key), { force: true });
    } catch (e) {
      this.logger.warn(`Failed to delete ${key}: ${(e as Error).message}`);
    }
  }

  /** Deletes every object under a prefix (used for account deletion). Returns number of objects. */
  async deletePrefix(prefix: string): Promise<number> {
    if (!prefix.endsWith('/')) throw new Error('Prefix must end with "/"');
    if (!this.s3) {
      const dir = this.localPath(prefix);
      const count = await countFiles(dir);
      await fs.rm(dir, { recursive: true, force: true });
      return count;
    }
    let token: string | undefined;
    let total = 0;
    do {
      const list = await this.s3.send(new ListObjectsV2Command({ Bucket: this.env.S3_BUCKET, Prefix: prefix, ContinuationToken: token }));
      const keys = (list.Contents ?? []).map((o) => ({ Key: o.Key! }));
      if (keys.length) {
        await this.s3.send(new DeleteObjectsCommand({ Bucket: this.env.S3_BUCKET, Delete: { Objects: keys } }));
        total += keys.length;
      }
      token = list.IsTruncated ? list.NextContinuationToken : undefined;
    } while (token);
    return total;
  }

  /** Short-lived URL a client can download/stream the object from. */
  async signedUrl(key: string, opts: { ttlSec?: number; downloadName?: string } = {}): Promise<string> {
    const ttl = opts.ttlSec ?? this.env.SIGNED_URL_TTL_SEC;
    if (this.s3) {
      return getSignedUrl(
        this.s3,
        new GetObjectCommand({
          Bucket: this.env.S3_BUCKET,
          Key: key,
          ResponseContentDisposition: opts.downloadName ? `attachment; filename="${opts.downloadName}"` : undefined,
        }),
        { expiresIn: ttl },
      );
    }
    const exp = Math.floor(Date.now() / 1000) + ttl;
    const sig = hmac(this.env.STORAGE_SIGNING_SECRET, `${key}:${exp}`);
    const dl = opts.downloadName ? `&dl=${encodeURIComponent(opts.downloadName)}` : '';
    return `${this.env.PUBLIC_API_URL}/v1/files/${key.split('/').map(encodeURIComponent).join('/')}?exp=${exp}&sig=${sig}${dl}`;
  }

  verifyLocalSignature(key: string, exp: number, sig: string): boolean {
    if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
    return safeEqual(hmac(this.env.STORAGE_SIGNING_SECRET, `${key}:${exp}`), sig);
  }

  localFilePath(key: string): string {
    return this.localPath(key);
  }
}

async function countFiles(dir: string): Promise<number> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    let n = 0;
    for (const e of entries) n += e.isDirectory() ? await countFiles(join(dir, e.name)) : 1;
    return n;
  } catch {
    return 0;
  }
}

export const StorageKeys = {
  ttsAudio: (userId: string, jobId: string) => `users/${userId}/tts/${jobId}.mp3`,
  media: (userId: string, mediaId: string, ext: string) => `users/${userId}/media/${mediaId}.${ext}`,
  mediaThumb: (userId: string, mediaId: string) => `users/${userId}/media/${mediaId}.thumb.jpg`,
  avatar: (userId: string, ext: string) => `users/${userId}/avatar-${Date.now()}.${ext}`,
  render: (userId: string, renderId: string) => `users/${userId}/renders/${renderId}.mp4`,
  renderThumb: (userId: string, renderId: string) => `users/${userId}/renders/${renderId}.jpg`,
  renderSubtitle: (userId: string, renderId: string, ext: string) => `users/${userId}/renders/${renderId}.${ext}`,
  userPrefix: (userId: string) => `users/${userId}/`,
  library: (mediaId: string, ext: string) => `library/${mediaId}.${ext}`,
  libraryThumb: (mediaId: string) => `library/${mediaId}.thumb.jpg`,
  voiceSample: (voiceId: string) => `voices/samples/${voiceId}-${Date.now()}.mp3`,
  evaluation: (evaluationId: string, sampleId: string) => `evaluations/${evaluationId}/${sampleId}.mp3`,
};
