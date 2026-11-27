import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import type { Request } from 'express';
import {
  adminBackgroundSchema,
  adminCaptionPresetSchema,
  adminEvaluationSchema,
  adminPlanUpdateSchema,
  adminProviderUpdateSchema,
  adminRatingSchema,
  adminUpdateUserSchema,
  adminVoiceSchema,
  LANGUAGES,
  PlanCode,
} from '@vox/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { zBody } from '../common/zod.pipe';
import { uploadInterceptor } from '../media/media.controller';
import { PlansService } from '../plans/plans.service';
import { EvaluationsService } from '../evaluations/evaluations.service';
import { AdminService } from './admin.service';
import { AdminContentService } from './admin-content.service';

const modelsSchema = z.record(z.enum(LANGUAGES), z.string().min(1).max(100));
const backgroundPatchSchema = adminBackgroundSchema.partial().extend({ sortOrder: z.number().int().optional() });

/**
 * Admin API. Access is enforced on the server for every call (RolesGuard): ADMIN and
 * SUPER_ADMIN may use these endpoints; destructive or financial settings require SUPER_ADMIN.
 * Every mutating call writes an audit log entry.
 */
@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly content: AdminContentService,
    private readonly plans: PlansService,
    private readonly evaluations: EvaluationsService,
  ) {}

  @Get('stats')
  stats() {
    return this.admin.stats();
  }

  @Get('usage')
  usage(@Query('days') days?: string) {
    return this.admin.usage(days ? Number(days) : 30);
  }

  // users
  @Get('users')
  users(@Query() q: { q?: string; plan?: string; role?: string; blocked?: string; cursor?: string; limit?: string }) {
    return this.admin.listUsers({ ...q, limit: q.limit ? Number(q.limit) : undefined });
  }

  @Get('users/:id')
  user(@Param('id') id: string) {
    return this.admin.userDetail(id);
  }

  @Patch('users/:id')
  updateUser(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(zBody(adminUpdateUserSchema)) body: z.infer<typeof adminUpdateUserSchema>, @Req() req: Request) {
    return this.admin.updateUser(actor, id, body, req.ip);
  }

  // plans & limits
  @Get('plans')
  listPlans() {
    return this.plans.listPlans();
  }

  @Roles('SUPER_ADMIN')
  @Patch('plans/:code')
  updatePlan(@CurrentUser() actor: AuthUser, @Param('code') code: PlanCode, @Body(zBody(adminPlanUpdateSchema)) body: z.infer<typeof adminPlanUpdateSchema>, @Req() req: Request) {
    return this.admin.updatePlan(actor, code, body, req.ip);
  }

  // providers
  @Get('providers')
  providers() {
    return this.admin.listProviders();
  }

  @Roles('SUPER_ADMIN')
  @Patch('providers/:id')
  updateProvider(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(zBody(adminProviderUpdateSchema)) body: z.infer<typeof adminProviderUpdateSchema>, @Req() req: Request) {
    return this.admin.updateProvider(actor, id, body, req.ip);
  }

  @Roles('SUPER_ADMIN')
  @Put('providers/:id/models')
  updateModels(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(zBody(modelsSchema)) body: z.infer<typeof modelsSchema>, @Req() req: Request) {
    return this.admin.updateProviderModels(actor, id, body, req.ip);
  }

  // voices
  @Get('voices')
  voices(@Query('language') language?: string) {
    return this.admin.listVoices(language);
  }

  @Post('voices')
  createVoice(@CurrentUser() actor: AuthUser, @Body(zBody(adminVoiceSchema)) body: z.infer<typeof adminVoiceSchema>, @Req() req: Request) {
    return this.admin.createVoice(actor, body, req.ip);
  }

  @Patch('voices/:id')
  updateVoice(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(zBody(adminVoiceSchema.partial())) body: Partial<z.infer<typeof adminVoiceSchema>>, @Req() req: Request) {
    return this.admin.updateVoice(actor, id, body, req.ip);
  }

  @Post('voices/:id/sample')
  regenerateSample(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Req() req: Request) {
    return this.admin.regenerateSample(actor, id, req.ip);
  }

  // evaluations (quality comparison)
  @Get('evaluations')
  evaluationsList() {
    return this.evaluations.list();
  }

  @Post('evaluations')
  createEvaluation(@CurrentUser() actor: AuthUser, @Body(zBody(adminEvaluationSchema)) body: z.infer<typeof adminEvaluationSchema>, @Req() req: Request) {
    return this.evaluations.create(actor, body, req.ip);
  }

  @Get('evaluations/leaderboard/:language')
  leaderboard(@Param('language') language: string) {
    return this.evaluations.leaderboard(language);
  }

  @Get('evaluations/:id')
  evaluation(@Param('id') id: string) {
    return this.evaluations.get(id);
  }

  @Post('evaluations/samples/:id/rate')
  rate(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(zBody(adminRatingSchema)) body: z.infer<typeof adminRatingSchema>) {
    return this.evaluations.rate(actor, id, body);
  }

  // errors / audit / jobs
  @Get('errors')
  errors(@Query('source') source?: string, @Query('cursor') cursor?: string) {
    return this.admin.errors({ source, cursor });
  }

  @Get('audit-logs')
  audit(@Query() q: { action?: string; actorId?: string; targetId?: string; cursor?: string }) {
    return this.admin.auditLogs(q);
  }

  @Post('tts-jobs/:id/retry')
  retryTts(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Req() req: Request) {
    return this.admin.retryFailedTts(actor, id, req.ip);
  }

  // content library
  @Get('backgrounds')
  backgrounds() {
    return this.content.backgrounds();
  }

  @Post('backgrounds')
  @UseInterceptors(uploadInterceptor)
  addBackground(
    @CurrentUser() actor: AuthUser,
    @UploadedFile() file: Express.Multer.File,
    @Body(zBody(adminBackgroundSchema)) body: z.infer<typeof adminBackgroundSchema>,
    @Req() req: Request,
  ) {
    return this.content.addBackground(actor, file, body, req.ip);
  }

  @Patch('backgrounds/:id')
  updateBackground(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(zBody(backgroundPatchSchema)) body: z.infer<typeof backgroundPatchSchema>, @Req() req: Request) {
    return this.content.updateBackground(actor, id, body, req.ip);
  }

  @HttpCode(204)
  @Delete('backgrounds/:id')
  async deleteBackground(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Req() req: Request) {
    await this.content.deleteBackground(actor, id, req.ip);
  }

  @Get('caption-styles')
  captionStyles() {
    return this.content.captionPresets();
  }

  @Put('caption-styles/:id')
  upsertCaptionStyle(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(zBody(adminCaptionPresetSchema)) body: z.infer<typeof adminCaptionPresetSchema>, @Req() req: Request) {
    return this.content.upsertCaptionPreset(actor, id, body, req.ip);
  }

  @HttpCode(204)
  @Delete('caption-styles/:id')
  async deleteCaptionStyle(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Req() req: Request) {
    await this.content.deleteCaptionPreset(actor, id, req.ip);
  }
}
