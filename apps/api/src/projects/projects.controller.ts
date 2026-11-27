import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { createProjectSchema, updateProjectSchema } from '@vox/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../common/decorators';
import { zBody } from '../common/zod.pipe';
import { ProjectsService } from './projects.service';

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('cursor') cursor?: string, @Query('limit') limit?: string, @Query('q') q?: string) {
    return this.projects.list(user, { cursor, limit: limit ? Number(limit) : undefined, q });
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(zBody(createProjectSchema)) body: z.infer<typeof createProjectSchema>) {
    return this.projects.create(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.projects.get(user, id);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zBody(updateProjectSchema)) body: z.infer<typeof updateProjectSchema>) {
    return this.projects.update(user, id, body);
  }

  @Post(':id/duplicate')
  duplicate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.projects.duplicate(user, id);
  }

  @HttpCode(204)
  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.projects.remove(user, id);
  }
}
