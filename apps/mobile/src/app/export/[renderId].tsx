import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { formatBytes, formatDuration } from '@vox/shared';
import { Banner, Button, Card, Header, Loading, ProgressBar, Screen, Txt } from '../../components/ui';
import { api } from '../../lib/api';
import { keys, useRender } from '../../lib/queries';
import { saveVideoToGallery, shareRemoteFile } from '../../lib/native';
import { jobErrorMessage, showError } from '../../lib/errors';
import { useT } from '../../i18n';
import { colors, space } from '../../theme';

/** Export progress → finished video player with save/share. Rendering continues in the background. */
export default function ExportProgress() {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const { renderId } = useLocalSearchParams<{ renderId: string }>();
  const render = useRender(renderId);
  const r = render.data;
  const player = useVideoPlayer(r?.status === 'COMPLETED' && r.url ? r.url : null, (p) => {
    p.loop = true;
  });
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);

  if (!r) return <Screen>{render.isLoading ? <Loading /> : <Header title={t('common.error')} />}</Screen>;
  const running = r.status === 'QUEUED' || r.status === 'PROCESSING';
  const aspect = r.width / r.height;

  async function retry() {
    try {
      await api(`/renders/${renderId}/retry`, { method: 'POST' });
      void qc.invalidateQueries({ queryKey: keys.render(renderId) });
    } catch (e) {
      showError(e);
    }
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={t('export.progressTitle')} subtitle={`${r.aspectRatio} · ${r.width}×${r.height} · ${r.fps} FPS`} />
      {running ? (
        <Card style={{ gap: space(4), alignItems: 'center', paddingVertical: space(10) }}>
          <Ionicons name="film" size={40} color={colors.violetBright} />
          <Txt variant="title">{r.progress}%</Txt>
          <View style={{ width: '100%' }}>
            <ProgressBar value={r.progress / 100} height={10} />
          </View>
          <Txt variant="label">{r.status === 'QUEUED' ? t('export.queued') : t('export.rendering')}</Txt>
          <Txt variant="caption" style={{ textAlign: 'center' }}>{t('export.background')}</Txt>
          {r.status === 'QUEUED' ? (
            <Button
              title={t('common.cancel')}
              variant="secondary"
              small
              onPress={() => void api(`/renders/${renderId}/cancel`, { method: 'POST' }).then(() => router.back()).catch(showError)}
            />
          ) : null}
        </Card>
      ) : null}
      {r.status === 'FAILED' || r.status === 'CANCELED' ? (
        <>
          <Banner tone="danger" text={`${t('export.failed')}. ${jobErrorMessage('render', r.errorCode, r.errorMessage)}`} />
          <Button title={t('common.retry')} icon="refresh" onPress={retry} />
        </>
      ) : null}
      {r.notices.includes('FPS_REDUCED_SOURCE') ? <Banner tone="info" text={t('export.fpsReduced')} /> : null}
      {r.status === 'COMPLETED' && r.url ? (
        <>
          <Banner tone="success" text={`${t('export.done')} ${formatDuration(r.durationSec ?? 0)} · ${formatBytes(r.sizeBytes ?? 0)}`} />
          <View style={{ width: '100%', aspectRatio: aspect, maxHeight: 460, alignSelf: 'center', borderRadius: 18, overflow: 'hidden', backgroundColor: '#000' }}>
            <VideoView player={player} style={{ width: '100%', height: '100%' }} contentFit="contain" nativeControls />
          </View>
          <View style={{ gap: space(3), marginTop: space(5) }}>
            <Button
              title={t('export.saveToGallery')}
              icon="download-outline"
              loading={busy === 'save'}
              onPress={async () => {
                setBusy('save');
                try {
                  await saveVideoToGallery(r.downloadUrl ?? r.url!, `vox-${r.id}.mp4`);
                } catch (e) {
                  showError(e);
                } finally {
                  setBusy(null);
                }
              }}
            />
            <Button
              title={t('common.share')}
              variant="secondary"
              icon="share-social-outline"
              loading={busy === 'share'}
              onPress={async () => {
                setBusy('share');
                try {
                  await shareRemoteFile(r.downloadUrl ?? r.url!, `vox-${r.id}.mp4`, 'video/mp4');
                } catch (e) {
                  showError(e);
                } finally {
                  setBusy(null);
                }
              }}
            />
            {Object.entries(r.subtitles).map(([ext, url]) => (
              <Button key={ext} title={`${t('common.download')} .${ext}`} variant="ghost" icon="document-text-outline" onPress={() => void shareRemoteFile(url, `vox-${r.id}.${ext}`, 'text/plain').catch(showError)} />
            ))}
          </View>
        </>
      ) : null}
      {r.expired ? <Banner tone="warning" text={t('player.expired')} /> : null}
    </Screen>
  );
}
