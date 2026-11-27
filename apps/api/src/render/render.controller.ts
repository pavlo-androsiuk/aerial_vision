import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createRenderSchema } from '@vox/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../common/decorators';
import { zBody } from '../common/zod.pipe';
import { RenderService } from './render.service';

@Controller('renders')
export class RenderController {
  constructor(private readonly renders: RenderService) {}

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post()
  create(@CurrentUser() user: AuthUser, @Body(zBody(createRenderSchema)) body: z.infer<typeof createRenderSchema>) {
    return this.renders.create(user, body);
  }

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('projectId') projectId?: string) {
    return this.renders.list(user, projectId);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.renders.get(user, id);
  }

  @Post(':id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.renders.cancel(user, id);
  }

  @Post(':id/retry')
  retry(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.renders.retry(user, id);
  }

  @HttpCode(204)
  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.renders.remove(user, id);
  }
}
