import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { registerDeviceSchema, updateProfileSchema } from '@vox/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../common/decorators';
import { zBody } from '../common/zod.pipe';
import { uploadInterceptor } from '../media/media.controller';
import { UsersService } from './users.service';

const deleteSchema = z.object({ password: z.string().max(128).optional(), confirm: z.string() });

@Controller()
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.users.me(user.id);
  }

  @Patch('me')
  update(@CurrentUser() user: AuthUser, @Body(zBody(updateProfileSchema)) body: z.infer<typeof updateProfileSchema>, @Req() req: Request) {
    return this.users.update(user, body, req.ip);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('me/avatar')
  @UseInterceptors(uploadInterceptor)
  avatar(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File) {
    return this.users.setAvatar(user, file);
  }

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Get('me/export')
  export(@CurrentUser() user: AuthUser) {
    return this.users.exportData(user.id);
  }

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(204)
  @Delete('me')
  async remove(@CurrentUser() user: AuthUser, @Body(zBody(deleteSchema)) body: z.infer<typeof deleteSchema>, @Req() req: Request) {
    await this.users.deleteAccount(user, body, req.ip);
  }

  @HttpCode(204)
  @Post('devices')
  async device(@CurrentUser() user: AuthUser, @Body(zBody(registerDeviceSchema)) body: z.infer<typeof registerDeviceSchema>) {
    await this.users.registerDevice(user.id, body.pushToken, body.platform);
  }

  @HttpCode(204)
  @Delete('devices/:token')
  async removeDevice(@CurrentUser() user: AuthUser, @Param('token') token: string) {
    await this.users.removeDevice(user.id, token);
  }
}
