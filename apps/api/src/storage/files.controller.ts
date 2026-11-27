import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { createReadStream, promises as fs } from 'node:fs';
import { extname } from 'node:path';
import { Public } from '../common/decorators';
import { Errors } from '../common/errors';
import { StorageService } from './storage.service';

const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.srt': 'application/x-subrip',
  '.vtt': 'text/vtt',
  '.json': 'application/json',
};

/**
 * Serves files of the `local` storage driver through HMAC-signed, expiring URLs.
 * Supports HTTP Range requests so audio/video can be streamed and scrubbed.
 * (With the S3 driver, clients receive S3 presigned URLs instead and this route is unused.)
 */
@Controller('files')
export class FilesController {
  constructor(private readonly storage: StorageService) {}

  @Public()
  @Get('*path')
  async serve(
    @Param('path') pathParam: string | string[],
    @Query('exp') exp: string,
    @Query('sig') sig: string,
    @Query('dl') dl: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const key = (Array.isArray(pathParam) ? pathParam.join('/') : pathParam).split('/').map(decodeURIComponent).join('/');
    if (this.storage.driver !== 'local') throw Errors.notFound('File');
    if (!sig || !this.storage.verifyLocalSignature(key, Number(exp), sig)) throw Errors.forbidden('Link expired or invalid');
    const filePath = this.storage.localFilePath(key);
    let stat;
    try {
      stat = await fs.stat(filePath);
    } catch {
      throw Errors.notFound('File');
    }
    const type = MIME[extname(key).toLowerCase()] ?? 'application/octet-stream';
    res.setHeader('Content-Type', type);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=300');
    if (dl) res.setHeader('Content-Disposition', `attachment; filename="${dl.replace(/[^\w.\- ]/g, '_')}"`);
    const range = res.req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      const start = m && m[1] ? Number(m[1]) : 0;
      const end = m && m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
      if (start >= stat.size || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
    res.setHeader('Content-Length', String(stat.size));
    createReadStream(filePath).pipe(res);
  }
}
