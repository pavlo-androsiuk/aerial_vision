import { Global, Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { RevenueCatService } from './revenuecat.service';

@Global()
@Module({ controllers: [BillingController], providers: [RevenueCatService], exports: [RevenueCatService] })
export class BillingModule {}
