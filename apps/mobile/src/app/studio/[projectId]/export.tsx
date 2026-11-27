import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ASPECT_RATIO_DIMENSIONS, dimensionsFor, formatDuration } from '@vox/shared';
import { Badge, Banner, Button, Card, Header, Loading, Screen, Section, Segmented, SwitchRow, Txt } from '../../../components/ui';
import { api } from '../../../lib/api';
import { isPlanError, showError } from '../../../lib/errors';
import type { Render } from '../../../lib/types';
import { useStudio } from '../../../hooks/useStudio';
import { useT } from '../../../i18n';
import { colors, space } from '../../../theme';

/** Export settings: quality, FPS (60 only when plan and source allow), subtitle files. */
export default function ExportSettings() {
  const t = useT();
  const router = useRouter();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const studio = useStudio(projectId);
  const plan = studio.plan;
  const [quality, setQuality] = useState<'720p' | '1080p'>(plan?.maxExportShortEdge === 1080 ? '1080p' : '720p');
  const [fps, setFps] = useState<'30' | '60'>('30');
  const [subs, setSubs] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (plan) setQuality(plan.maxExportShortEdge >= 1080 ? '1080p' : '720p');
  }, [plan?.maxExportShortEdge]); // eslint-disable-line react-hooks/exhaustive-deps
  const c = studio.composition;
  if (!c || !plan) return <Loading />;

  const dims = dimensionsFor(c.aspectRatio, quality === '1080p' ? 1080 : 720);
  const usage = studio.me.data?.usage;
  const remainingSec = usage ? usage.renderSecondsLimit - usage.renderSecondsUsed : 0;
  const bgMedia = c.background.type === 'video' ? studio.media.data?.find((m) => m.id === c.background.mediaId) : null;
  const sourceFpsLow = !!bgMedia?.fps && bgMedia.fps < 50;

  async function start() {
    await studio.flush().catch(() => undefined);
    setBusy(true);
    try {
      const r = await api<Render>('/renders', {
        body: { projectId, quality, fps: Number(fps), includeSubtitleFiles: subs, idempotencyKey: `render-${projectId}-${studio.project.data?.version}-${quality}-${fps}-${subs}` },
      });
      router.replace(`/export/${r.id}`);
    } catch (e) {
      if (isPlanError(e)) router.push('/subscription');
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={t('export.title')} />
      <Card style={{ gap: 6 }}>
        <Txt variant="heading">MP4 · H.264 · AAC</Txt>
        <Txt variant="label">
          {c.aspectRatio} ({ASPECT_RATIO_DIMENSIONS[c.aspectRatio].label}) · {dims.width}×{dims.height} · {fps} FPS · {formatDuration(studio.totalDuration)}
        </Txt>
        {plan.watermark ? <Badge label={t('export.watermark')} tone="warning" /> : null}
      </Card>

      <Section title={t('export.quality')}>
        <Segmented
          value={quality}
          onChange={(q) => (q === '1080p' && plan.maxExportShortEdge < 1080 ? router.push('/subscription') : setQuality(q))}
          options={[
            { value: '720p', label: '720p' },
            { value: '1080p', label: plan.maxExportShortEdge < 1080 ? '1080p 🔒' : '1080p' },
          ]}
        />
      </Section>
      <Section title={t('export.fps')}>
        <Segmented
          value={fps}
          onChange={(f) => (f === '60' && !plan.allow60fps ? router.push('/subscription') : setFps(f))}
          options={[
            { value: '30', label: '30 FPS' },
            { value: '60', label: plan.allow60fps ? '60 FPS' : '60 FPS 🔒' },
          ]}
        />
        {fps === '60' && sourceFpsLow ? <Banner tone="info" text={t('export.fpsReduced')} /> : null}
      </Section>
      <SwitchRow label={t('export.subtitleFiles')} value={subs} disabled={!plan.extraExports} hint={!plan.extraExports ? 'BUSINESS' : undefined} onChange={setSubs} />
      {usage && remainingSec < studio.totalDuration ? <Banner tone="danger" text={t('errors.QUOTA_EXCEEDED')} action={t('common.upgrade')} onAction={() => router.push('/subscription')} /> : null}
      <View style={{ marginTop: space(6), gap: space(2) }}>
        <Button title={t('export.start')} icon="rocket-outline" loading={busy} onPress={start} />
        <Txt variant="caption" style={{ textAlign: 'center' }} color={colors.faint}>{t('export.background')}</Txt>
      </View>
    </Screen>
  );
}
