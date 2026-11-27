import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { diskStorage } from 'multer';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../common/decorators';
import { zBody } from '../common/zod.pipe';
import { MediaService } from './media.service';

export const UPLOAD_DIR = resolve(process.env.RENDER_TMP_DIR ?? './tmp', 'uploads');
mkdirSync(UPLOAD_DIR, { recursive: true });

/** Hard upper bound for any upload; plan-specific limits are enforced after the upload. */
export const MAX_UPLOAD_BYTES = 512 * 1024 * 1024;

export const uploadInterceptor = FileInterceptor('file', {
  storage: diskStorage({ destination: UPLOAD_DIR, filename: (_req, _file, cb) => cb(null, `${randomUUID()}.upload`) }),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

const uploadBody = z.object({ kind: z.enum(['IMAGE', 'VIDEO', 'AUDIO', 'LOGO']) });

@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post()
  @UseInterceptors(uploadInterceptor)
  upload(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File, @Body(zBody(uploadBody)) body: z.infer<typeof uploadBody>) {
    return this.media.upload(user, file, body.kind);
  }

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('kind') kind?: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'LOGO') {
    return this.media.list(user, kind);
  }

  @HttpCode(204)
  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.media.remove(user, id);
  }
}

export { join };
