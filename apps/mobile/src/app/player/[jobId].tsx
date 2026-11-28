import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Slider from '@react-native-community/slider';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { formatDuration, WordTiming } from '@vox/shared';
import { Badge, Banner, Button, Card, Header, Loading, ProgressBar, Screen, Txt } from '../../components/ui';
import { api } from '../../lib/api';
import { keys, useTtsJob } from '../../lib/queries';
import { shareRemoteFile } from '../../lib/native';
import { errorMessage, jobErrorMessage, showError } from '../../lib/errors';
import { usePlaybackClock } from '../../hooks/usePlaybackClock';
import { useT } from '../../i18n';
import { colors, fonts, space } from '../../theme';

/** Audio player with progress while generating, karaoke transcript, seek, pause/resume and download. */
export default function Player() {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const job = useTtsJob(jobId);
  const j = job.data;
  const player = useAudioPlayer(j?.audioUrl ? { uri: j.audioUrl } : null, { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);
  const time = usePlaybackClock(player, status.playing, status.currentTime);
  const [saving, setSaving] = useState(false);
  const duration = status.duration || j?.durationSec || 0;
  const words = useMemo(() => j?.words ?? [], [j?.words]);
  const activeIdx = findActive(words, time);

  // The worker attached this voice-over to its project – refresh cached project/usage data.
  useEffect(() => {
    if (j?.status === 'COMPLETED') {
      if (j.projectId) void qc.invalidateQueries({ queryKey: keys.project(j.projectId) });
      void qc.invalidateQueries({ queryKey: ['projects'] });
      void qc.invalidateQueries({ queryKey: keys.me });
    }
  }, [j?.status, j?.projectId, qc]);

  async function retry() {
    try {
      await api(`/tts/jobs/${jobId}/retry`, { method: 'POST' });
      void qc.invalidateQueries({ queryKey: keys.job(jobId) });
    } catch (e) {
      showError(e);
    }
  }
  async function cancel() {
    try {
      await api(`/tts/jobs/${jobId}/cancel`, { method: 'POST' });
      void qc.invalidateQueries({ queryKey: keys.job(jobId) });
    } catch (e) {
      showError(e);
    }
  }

  if (!j) return <Screen>{job.isLoading ? <Loading /> : <Header title={job.error ? errorMessage(job.error) : t('common.error')} />}</Screen>;
  const running = j.status === 'QUEUED' || j.status === 'PROCESSING';

  return (
    <Screen>
      <Header title={t('player.title')} subtitle={`${j.language.toUpperCase()} · ${j.billableChars} ${t('editor.chars')}`} />
      {running ? (
        <Card style={{ gap: space(3), marginTop: space(2) }}>
          <Txt variant="heading">{j.status === 'QUEUED' ? t('editor.queued') : t('editor.generating')}</Txt>
          <ProgressBar value={j.progress / 100} />
          <Txt variant="caption">{t('export.background')}</Txt>
          {j.status === 'QUEUED' ? <Button title={t('common.cancel')} variant="secondary" small onPress={cancel} /> : null}
        </Card>
      ) : null}
      {j.status === 'FAILED' || j.status === 'CANCELED' ? (
        <>
          <Banner tone="danger" text={`${t('player.failed')}. ${j.status === 'CANCELED' ? t('common.canceled') : jobErrorMessage('tts', j.errorCode, j.errorMessage)}`} />
          <Button title={t('common.retry')} icon="refresh" onPress={retry} />
        </>
      ) : null}
      {j.expired ? <Banner tone="warning" text={t('player.expired')} /> : null}

      {j.status === 'COMPLETED' && !j.expired ? (
        <>
          <Card gradient style={{ marginTop: space(2), gap: space(3) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={status.playing ? t('common.pause') : t('common.play')}
                onPress={() => {
                  if (status.playing) player.pause();
                  else {
                    if (status.didJustFinish || (duration && status.currentTime >= duration - 0.05)) void player.seekTo(0);
                    player.play();
                  }
                }}
                style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.violet, alignItems: 'center', justifyContent: 'center' }}
              >
                <Ionicons name={status.playing ? 'pause' : 'play'} size={28} color="#fff" style={{ marginLeft: status.playing ? 0 : 3 }} />
              </Pressable>
              <View style={{ flex: 1 }}>
                <Slider
                  accessibilityLabel={t('common.seek')}
                  value={time}
                  minimumValue={0}
                  maximumValue={Math.max(0.1, duration)}
                  onSlidingComplete={(v) => void player.seekTo(v)}
                  minimumTrackTintColor={colors.violetBright}
                  maximumTrackTintColor={colors.line}
                  thumbTintColor={colors.text}
                />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Txt variant="caption">{formatDuration(time)}</Txt>
                  <Txt variant="caption">{formatDuration(duration)}</Txt>
                </View>
              </View>
            </View>
            <Badge label={t(`player.sync.${j.syncAccuracy ?? 'estimated'}`)} tone={j.syncAccuracy === 'estimated' ? 'warning' : 'success'} />
          </Card>

          <Card style={{ marginTop: space(4) }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 18, lineHeight: 30, color: colors.faint }} accessibilityLiveRegion="polite">
              {words.map((w, i) => (
                <Text
                  key={i}
                  onPress={() => void player.seekTo(w.start)}
                  style={i === activeIdx ? { color: '#fff', backgroundColor: colors.violetSoft } : i < activeIdx ? { color: colors.silver } : null}
                >
                  {w.text}{' '}
                </Text>
              ))}
            </Text>
          </Card>

          <View style={{ gap: space(3), marginTop: space(6) }}>
            {j.projectId ? <Button title={t('player.makeVideo')} icon="film" onPress={() => router.push(`/studio/${j.projectId}`)} /> : null}
            <Button
              title={t('player.saveAudio')}
              variant="secondary"
              icon="download-outline"
              loading={saving}
              onPress={async () => {
                setSaving(true);
                try {
                  await shareRemoteFile(j.audioUrl!, `vox-${j.id}.mp3`, 'audio/mpeg');
                } catch (e) {
                  showError(e);
                } finally {
                  setSaving(false);
                }
              }}
            />
          </View>
        </>
      ) : null}
    </Screen>
  );
}

function findActive(words: WordTiming[], t: number): number {
  let lo = 0;
  let hi = words.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid]!.start <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
