import { Linking, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { formatNumber } from '@vox/shared';
import { Banner, Button, Card, Header, Loading, Screen, Section, Txt } from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { config } from '../lib/config';
import { useMe } from '../lib/queries';
import { useT } from '../i18n';
import { colors, space } from '../theme';

interface Stats {
  users: { total: number; new7d: number; active30d: number; blocked: number; byPlan: Record<string, number> };
  today: { generations: number; failedGenerations: number; renders: number };
  month: { providerCostUsd: number; billableChars: number; estimatedNetMrrUsd: number };
  queues: { tts: Record<string, number>; render: Record<string, number> };
}

/**
 * Admin Dashboard (mobile): read-only key metrics for ADMIN/SUPER_ADMIN.
 * The server enforces the role – this screen only renders what the API allows.
 * Full management (users, providers, voices, prices, audit) lives in the web admin panel.
 */
export default function AdminDashboard() {
  const t = useT();
  const me = useMe();
  const stats = useQuery({ queryKey: ['admin-stats'], queryFn: () => api<Stats>('/admin/stats'), refetchInterval: 20_000, enabled: me.data?.role !== 'USER' });

  return (
    <Screen>
      <Header title={t('admin.title')} />
      {stats.isLoading ? <Loading /> : null}
      {stats.error ? <Banner tone="danger" text={errorMessage(stats.error)} /> : null}
      {stats.data ? (
        <>
          <View style={{ flexDirection: 'row', gap: space(3) }}>
            <Metric label={t('admin.users')} value={formatNumber(stats.data.users.total)} hint={`+${stats.data.users.new7d} / 7d`} />
            <Metric label={t('admin.today')} value={formatNumber(stats.data.today.generations)} hint={`${stats.data.today.failedGenerations} ✕ · ${stats.data.today.renders} 🎬`} />
          </View>
          <View style={{ flexDirection: 'row', gap: space(3), marginTop: space(3) }}>
            <Metric label={t('admin.cost')} value={`$${stats.data.month.providerCostUsd.toFixed(2)}`} hint={`${formatNumber(stats.data.month.billableChars)} chars`} />
            <Metric label={t('admin.mrr')} value={`$${stats.data.month.estimatedNetMrrUsd.toFixed(2)}`} hint={Object.entries(stats.data.users.byPlan).map(([k, v]) => `${k} ${v}`).join(' · ')} />
          </View>
          <Section title={t('admin.queues')}>
            <Card>
              {(['tts', 'render'] as const).map((q, i) => (
                <Txt key={q} style={i ? { marginTop: 6 } : undefined}>
                  {t(q === 'tts' ? 'admin.tts' : 'admin.video')}: {stats.data!.queues[q].waiting ?? 0} {t('admin.waiting')} · {stats.data!.queues[q].active ?? 0} {t('admin.active')} ·{' '}
                  {stats.data!.queues[q].failed ?? 0} {t('admin.failed')}
                </Txt>
              ))}
            </Card>
          </Section>
        </>
      ) : null}
      <Button title={t('admin.webPanel')} icon="open-outline" variant="secondary" style={{ marginTop: space(6) }} onPress={() => void Linking.openURL(config.adminWebUrl)} />
    </Screen>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card style={{ flex: 1 }}>
      <Txt variant="overline">{label}</Txt>
      <Txt variant="title" style={{ marginTop: 6 }}>{value}</Txt>
      {hint ? <Txt variant="caption" color={colors.faint}>{hint}</Txt> : null}
    </Card>
  );
}
