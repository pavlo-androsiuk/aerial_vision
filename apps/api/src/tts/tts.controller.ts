import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { analyzeTextSchema, createTtsJobSchema, previewTtsSchema } from '@vox/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../common/decorators';
import { zBody } from '../common/zod.pipe';
import { TtsService } from './tts.service';

@Controller('tts')
export class TtsController {
  constructor(private readonly tts: TtsService) {}

  /** Character count, detected language, mixed-language warnings, duration and credit estimate. */
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @HttpCode(200)
  @Post('analyze')
  analyze(@CurrentUser() user: AuthUser, @Body(zBody(analyzeTextSchema)) body: z.infer<typeof analyzeTextSchema>) {
    return this.tts.analyze(user, body);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post('preview')
  preview(@CurrentUser() user: AuthUser, @Body(zBody(previewTtsSchema)) body: z.infer<typeof previewTtsSchema>) {
    return this.tts.preview(user, body);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('jobs')
  create(@CurrentUser() user: AuthUser, @Body(zBody(createTtsJobSchema)) body: z.infer<typeof createTtsJobSchema>) {
    return this.tts.create(user, body);
  }

  @Get('jobs')
  list(@CurrentUser() user: AuthUser, @Query('cursor') cursor?: string, @Query('limit') limit?: string, @Query('projectId') projectId?: string) {
    return this.tts.list(user, { cursor, limit: limit ? Number(limit) : undefined, projectId });
  }

  @Get('jobs/:id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('words') words?: string) {
    return this.tts.get(user, id, words === '1' || words === 'true');
  }

  @Post('jobs/:id/retry')
  retry(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.tts.retry(user, id);
  }

  @Post('jobs/:id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.tts.cancel(user, id);
  }

  @HttpCode(204)
  @Delete('jobs/:id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.tts.remove(user, id);
  }
}
