import { Controller, Get, Param, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthUser, CurrentUser } from '../common/decorators';
import { VoicesService } from './voices.service';

@Controller('voices')
export class VoicesController {
  constructor(private readonly voices: VoicesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('language') language?: string, @Query('gender') gender?: string) {
    return this.voices.list(user.id, { language, gender });
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.voices.get(user.id, id);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get(':id/sample')
  sample(@Param('id') id: string) {
    return this.voices.sampleUrl(id);
  }
}
