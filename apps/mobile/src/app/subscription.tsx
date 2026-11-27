import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { formatNumber, PlanCode } from '@vox/shared';
import { Badge, Banner, Button, Card, Header, Loading, Screen, Txt } from '../components/ui';
import { keys, useMe, usePlans } from '../lib/queries';
import { getStorePackages, purchase, restorePurchases, StorePackage } from '../lib/native';
import { showError } from '../lib/errors';
import { config } from '../lib/config';
import type { PlanDto } from '../lib/types';
import { useT } from '../i18n';
import { colors, space } from '../theme';

/**
 * Subscription plans. Limits come from the API (same values the server enforces); prices and the
 * purchase flow come from the App Store / Google Play through RevenueCat.
 */
export default function SubscriptionPlans() {
  const t = useT();
  const qc = useQueryClient();
  const me = useMe();
  const plans = usePlans();
  const [packages, setPackages] = useState<StorePackage[] | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!me.data) return;
    getStorePackages(me.data.id)
      .then(setPackages)
      .catch(() => setPackages(null));
  }, [me.data?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const pkgFor = (p: PlanDto) => packages?.find((x) => x.productId.toLowerCase().includes(p.code.toLowerCase()) || x.identifier.toLowerCase().includes(p.code.toLowerCase()));

  async function buy(p: PlanDto) {
    const pkg = pkgFor(p);
    if (!pkg) return;
    setBusy(p.code);
    try {
      await purchase(pkg);
      await qc.invalidateQueries({ queryKey: keys.me });
    } catch (e) {
      if ((e as { userCancelled?: boolean }).userCancelled) return;
      showError(e);
    } finally {
      setBusy(null);
    }
  }

  if (!plans.data || !me.data) return <Screen>{<Loading />}</Screen>;
  const current = me.data.planCode;

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={t('plans.title')} subtitle={t('plans.subtitle')} />
      {packages === null ? <Banner tone="info" text={t('plans.storeOnly')} /> : null}
      <View style={{ gap: space(4) }}>
        {plans.data.map((p) => (
          <PlanCard key={p.code} plan={p} current={p.code === current} price={p.code === 'FREE' ? '0' : pkgFor(p)?.priceString} onBuy={() => void buy(p)} busy={busy === p.code} canBuy={!!pkgFor(p)} />
        ))}
      </View>
      <Button
        title={t('plans.restore')}
        variant="ghost"
        style={{ marginTop: space(4) }}
        onPress={async () => {
          try {
            await restorePurchases(me.data!.id);
            await qc.invalidateQueries({ queryKey: keys.me });
          } catch (e) {
            showError(e);
          }
        }}
      />
      <Txt variant="caption" style={{ textAlign: 'center', marginTop: space(2) }}>{t('plans.legal')}</Txt>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space(4), marginTop: space(3) }}>
        <Txt variant="caption" color={colors.violetBright} onPress={() => void Linking.openURL(config.termsUrl)}>{t('settings.terms')}</Txt>
        <Txt variant="caption" color={colors.violetBright} onPress={() => void Linking.openURL(config.privacyUrl)}>{t('settings.privacyPolicy')}</Txt>
      </View>
    </Screen>
  );
}

function PlanCard({ plan, current, price, onBuy, busy, canBuy }: { plan: PlanDto; current: boolean; price?: string; onBuy: () => void; busy: boolean; canBuy: boolean }) {
  const t = useT();
  const features: [boolean, string][] = [
    [true, `${formatNumber(plan.monthlyCredits)} ${t('plans.creditsMonth')}`],
    [true, `${formatNumber(plan.maxCharsPerGeneration)} ${t('plans.charsPerGen')}`],
    [true, `${t('profile.videoMinutes')}: ${Math.round(plan.monthlyRenderSeconds / 60)} min`],
    [true, `MP4 ${plan.maxExportShortEdge}p`],
    [!plan.watermark, t('plans.noWatermark')],
    [true, plan.allCaptionStyles ? t('plans.allStyles') : t('plans.basicStyles')],
    [plan.customBackgrounds, t('plans.customBg')],
    [plan.voiceTiers.includes('premium'), t('plans.premiumVoices')],
    [plan.priority >= 10, t('plans.priority')],
    [plan.extraExports, t('plans.extraExports')],
  ];
  const highlight = plan.code === ('PRO' as PlanCode);
  return (
    <Card gradient={highlight} style={{ borderColor: highlight ? '#4C2F94' : undefined, gap: space(2) }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt variant="title">{plan.name}</Txt>
        {current ? <Badge label={t('plans.current')} tone="success" /> : null}
      </View>
      <Txt variant="heading" color={colors.silver}>
        {price ? `${price} ` : plan.priceMonthlyUsd ? `$${plan.priceMonthlyUsd} ` : '0 '}
        <Txt variant="caption">{t('plans.monthly')}</Txt>
      </Txt>
      {features.map(([on, label]) => (
        <View key={label} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Ionicons name={on ? 'checkmark-circle' : 'close-circle-outline'} size={18} color={on ? colors.violetBright : colors.faint} />
          <Txt variant="label" color={on ? colors.text : colors.faint}>{label}</Txt>
        </View>
      ))}
      {plan.code !== 'FREE' && !current ? <Button title={t('plans.subscribe')} onPress={onBuy} loading={busy} disabled={!canBuy} style={{ marginTop: space(2) }} /> : null}
    </Card>
  );
}
