import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PlanCode } from '@vox/shared';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { safeEqual } from '../common/crypto';
import type { SubscriptionStatus, SubscriptionStore } from '../generated/prisma/client';

interface RcEntitlement {
  expires_date: string | null;
  product_identifier: string;
  purchase_date: string;
}
interface RcSubscription {
  store: string;
  expires_date: string | null;
  purchase_date: string;
  unsubscribe_detected_at: string | null;
  billing_issues_detected_at: string | null;
  grace_period_expires_date?: string | null;
}
interface RcSubscriber {
  entitlements: Record<string, RcEntitlement>;
  subscriptions: Record<string, RcSubscription>;
}

export interface RevenueCatWebhook {
  api_version?: string;
  event: {
    id: string;
    type: string;
    app_user_id: string;
    original_app_user_id?: string;
    aliases?: string[];
    entitlement_ids?: string[] | null;
    product_id?: string;
    store?: string;
    expiration_at_ms?: number | null;
    purchased_at_ms?: number;
    environment?: string;
  };
}

const STORE_MAP: Record<string, SubscriptionStore> = {
  APP_STORE: 'APP_STORE',
  MAC_APP_STORE: 'APP_STORE',
  app_store: 'APP_STORE',
  PLAY_STORE: 'PLAY_STORE',
  play_store: 'PLAY_STORE',
  STRIPE: 'STRIPE',
  stripe: 'STRIPE',
  PROMOTIONAL: 'PROMOTIONAL',
  promotional: 'PROMOTIONAL',
};

/**
 * RevenueCat integration (Apple In-App Purchases + Google Play Billing).
 * The server never trusts the app about what was purchased: entitlements are verified with
 * the RevenueCat REST API (secret key) on webhook events and on explicit sync requests.
 */
@Injectable()
export class RevenueCatService {
  private readonly logger = new Logger(RevenueCatService.name);
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly audit: AuditService,
  ) {}

  get configured(): boolean {
    return !!this.env.REVENUECAT_API_KEY;
  }

  private async rc(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(`https://api.revenuecat.com/v1${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${this.env.REVENUECAT_API_KEY}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    });
    if (!res.ok && res.status !== 404) throw new Error(`RevenueCat ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res;
  }

  async getSubscriber(appUserId: string): Promise<RcSubscriber | null> {
    const res = await this.rc(`/subscribers/${encodeURIComponent(appUserId)}`);
    if (res.status === 404) return null;
    const json = (await res.json()) as { subscriber: RcSubscriber };
    return json.subscriber;
  }

  async deleteSubscriber(appUserId: string): Promise<void> {
    if (!this.configured) return;
    await this.rc(`/subscribers/${encodeURIComponent(appUserId)}`, { method: 'DELETE' });
  }

  /** Maps active entitlements → our plan (highest priority wins). */
  async planForEntitlements(active: string[]): Promise<PlanCode> {
    if (!active.length) return 'FREE';
    const rows = await this.prisma.plan.findMany({ where: { revenueCatEntitlement: { in: active } }, orderBy: { priority: 'desc' } });
    return (rows[0]?.code as PlanCode) ?? 'FREE';
  }

  async syncUser(userId: string): Promise<{ planCode: PlanCode }> {
    if (!this.configured) throw Errors.unavailable('BILLING_NOT_CONFIGURED', 'Billing is not configured on the server');
    const sub = await this.getSubscriber(userId);
    const now = Date.now();
    const active = Object.entries(sub?.entitlements ?? {}).filter(([, e]) => !e.expires_date || Date.parse(e.expires_date) > now);
    const planCode = await this.planForEntitlements(active.map(([id]) => id));
    const ent = active.find(([id]) => id) ?? null;
    const product = ent ? sub!.subscriptions[ent[1].product_identifier] : undefined;
    let status: SubscriptionStatus = 'ACTIVE';
    if (product?.billing_issues_detected_at) status = product.grace_period_expires_date ? 'GRACE_PERIOD' : 'BILLING_ISSUE';
    else if (product?.unsubscribe_detected_at) status = 'CANCELED';
    await this.apply(userId, {
      planCode,
      status: planCode === 'FREE' ? 'EXPIRED' : status,
      store: STORE_MAP[product?.store ?? ''] ?? 'APP_STORE',
      productId: ent?.[1].product_identifier ?? null,
      periodStart: product?.purchase_date ? new Date(product.purchase_date) : null,
      periodEnd: ent?.[1].expires_date ? new Date(ent[1].expires_date) : null,
      willRenew: !!product && !product.unsubscribe_detected_at,
    });
    return { planCode };
  }

  private async apply(
    userId: string,
    s: { planCode: PlanCode; status: SubscriptionStatus; store: SubscriptionStore; productId: string | null; periodStart: Date | null; periodEnd: Date | null; willRenew: boolean; eventId?: string },
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { subscription: true } });
    if (!user) return;
    // Admin-granted or promotional plans are not overwritten by an empty store state.
    const manual = user.subscription && (user.subscription.store === 'ADMIN' || user.subscription.store === 'PROMOTIONAL');
    const manualActive = manual && (!user.subscription!.currentPeriodEnd || user.subscription!.currentPeriodEnd > new Date());
    if (s.planCode === 'FREE' && manualActive) return;
    await this.prisma.subscription.upsert({
      where: { userId },
      create: {
        userId,
        planCode: s.planCode,
        status: s.status,
        store: s.store,
        productId: s.productId,
        currentPeriodStart: s.periodStart,
        currentPeriodEnd: s.periodEnd,
        willRenew: s.willRenew,
        lastEventId: s.eventId,
      },
      update: {
        planCode: s.planCode,
        status: s.status,
        store: s.store,
        productId: s.productId,
        currentPeriodStart: s.periodStart,
        currentPeriodEnd: s.periodEnd,
        willRenew: s.willRenew,
        lastEventId: s.eventId,
      },
    });
    if (user.planCode !== s.planCode) {
      await this.prisma.user.update({ where: { id: userId }, data: { planCode: s.planCode } });
      await this.audit.log(null, { action: 'billing.plan_changed', targetType: 'User', targetId: userId, metadata: { from: user.planCode, to: s.planCode, store: s.store } });
    }
  }

  verifyWebhookAuth(header: string | undefined): void {
    const expected = this.env.REVENUECAT_WEBHOOK_AUTH;
    if (!expected) throw Errors.unavailable('BILLING_NOT_CONFIGURED', 'Webhook not configured');
    const got = (header ?? '').replace(/^Bearer\s+/i, '');
    if (!safeEqual(got, expected.replace(/^Bearer\s+/i, ''))) throw Errors.unauthorized('Invalid webhook authorization');
  }

  async handleWebhook(body: RevenueCatWebhook): Promise<{ status: string }> {
    const e = body?.event;
    if (!e?.id || !e.app_user_id) throw Errors.validation({ event: 'Malformed event' });
    const seen = await this.prisma.revenueCatEvent.findUnique({ where: { id: e.id } });
    if (seen) return { status: 'duplicate' };
    const candidates = [e.app_user_id, e.original_app_user_id, ...(e.aliases ?? [])].filter(Boolean) as string[];
    const user = await this.prisma.user.findFirst({ where: { id: { in: candidates } } });
    await this.prisma.revenueCatEvent.create({ data: { id: e.id, type: e.type, appUserId: e.app_user_id, payload: body as object } });
    if (!user) {
      this.logger.warn(`RevenueCat event ${e.id} for unknown user ${e.app_user_id}`);
      return { status: 'ignored' };
    }
    if (e.type === 'TEST') return { status: 'ok' };
    if (this.configured) {
      await this.syncUser(user.id);
      return { status: 'synced' };
    }
    // Without a REST key, fall back to the (authenticated) event payload.
    const expired = e.type === 'EXPIRATION' || (e.expiration_at_ms != null && e.expiration_at_ms < Date.now());
    const planCode = expired ? 'FREE' : await this.planForEntitlements(e.entitlement_ids ?? []);
    const status: SubscriptionStatus = expired
      ? 'EXPIRED'
      : e.type === 'BILLING_ISSUE'
        ? 'BILLING_ISSUE'
        : e.type === 'CANCELLATION'
          ? 'CANCELED'
          : 'ACTIVE';
    await this.apply(user.id, {
      planCode,
      status,
      store: STORE_MAP[e.store ?? ''] ?? 'APP_STORE',
      productId: e.product_id ?? null,
      periodStart: e.purchased_at_ms ? new Date(e.purchased_at_ms) : null,
      periodEnd: e.expiration_at_ms ? new Date(e.expiration_at_ms) : null,
      willRenew: e.type !== 'CANCELLATION' && !expired,
      eventId: e.id,
    });
    return { status: 'applied' };
  }
}
