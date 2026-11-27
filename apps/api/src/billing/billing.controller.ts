import { Body, Controller, Get, Headers, HttpCode, Post } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { PlansService } from '../plans/plans.service';
import { AuthUser, CurrentUser, Public } from '../common/decorators';
import { RevenueCatService, RevenueCatWebhook } from './revenuecat.service';

@Controller('billing')
export class BillingController {
  constructor(
    private readonly plans: PlansService,
    private readonly rc: RevenueCatService,
  ) {}

  /** Plan catalogue for the paywall (limits are informative; prices come from the stores). */
  @Public()
  @Get('plans')
  list() {
    return this.plans.listPlans();
  }

  /** Called by the app after a purchase/restore: re-verifies entitlements with RevenueCat. */
  @HttpCode(200)
  @Post('sync')
  sync(@CurrentUser() user: AuthUser) {
    return this.rc.syncUser(user.id);
  }

  @Public()
  @SkipThrottle()
  @HttpCode(200)
  @Post('revenuecat/webhook')
  webhook(@Headers('authorization') auth: string | undefined, @Body() body: RevenueCatWebhook) {
    this.rc.verifyWebhookAuth(auth);
    return this.rc.handleWebhook(body);
  }
}
