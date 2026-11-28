import { useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useQueryClient } from '@tanstack/react-query';
import { formatDuration, LOGO_POSITIONS, VideoComposition } from '@vox/shared';
import { Button, Card, Chip, Header, Loading, SliderRow, SwitchRow, Txt } from '../../../components/ui';
import { SaveIndicator } from '../../../components/SaveIndicator';
import { useStudio } from '../../../hooks/useStudio';
import { uploadFile } from '../../../lib/api';
import { keys } from '../../../lib/queries';
import { showError } from '../../../lib/errors';
import type { Media } from '../../../lib/types';
import { useT } from '../../../i18n';
import { colors, radius, space } from '../../../theme';

/** Timeline: one track per element (voice, captions, background, music, logo) with its settings. */
export default function TimelineEditor() {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const studio = useStudio(projectId);
  const { width } = useWindowDimensions();
  const [busy, setBusy] = useState<'music' | 'logo' | null>(null);
  const c = studio.composition;
  if (!c) return <Loading />;
  const D = Math.max(0.1, studio.totalDuration);
  const trackW = width - space(10) - 96;
  const up = (fn: (x: VideoComposition) => VideoComposition) => studio.update(fn);

  async function addMusic() {
    const res = await DocumentPicker.getDocumentAsync({ type: ['audio/*'], copyToCacheDirectory: true });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    setBusy('music');
    try {
      const m = await uploadFile<Media>('/media', { uri: a.uri, name: a.name, type: a.mimeType ?? 'audio/mpeg' }, { kind: 'AUDIO' });
      await qc.invalidateQueries({ queryKey: keys.media() });
      up((x) => ({ ...x, music: { mediaId: m.id, volume: 0.15, startAt: 0, fadeInSec: 0.5, fadeOutSec: 1.5, ducking: true } }));
    } catch (e) {
      showError(e);
    } finally {
      setBusy(null);
    }
  }

  async function addLogo() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 1 });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    setBusy('logo');
    try {
      const m = await uploadFile<Media>('/media', { uri: a.uri, name: a.fileName ?? 'logo.png', type: a.mimeType ?? 'image/png' }, { kind: 'LOGO' });
      await qc.invalidateQueries({ queryKey: keys.media() });
      up((x) => ({ ...x, logo: { mediaId: m.id, position: 'top-right', scale: 0.18, opacity: 0.9, showFrom: 0, showUntil: null } }));
    } catch (e) {
      showError(e);
    } finally {
      setBusy(null);
    }
  }

  const bar = (from: number, to: number, color: string) => (
    <View style={{ width: trackW, height: 26, backgroundColor: colors.surface2, borderRadius: 8, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', left: (from / D) * trackW, width: Math.max(4, ((to - from) / D) * trackW), top: 0, bottom: 0, backgroundColor: color, borderRadius: 8 }} />
    </View>
  );
  const voiceStart = c.voice.delaySec;
  const voiceEnd = voiceStart + studio.voiceDuration;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space(5), paddingBottom: space(14) }}>
        <Header title={t('timeline.title')} subtitle={formatDuration(D)} right={<SaveIndicator state={studio.saveState} />} />
        <Card style={{ gap: 10 }}>
          <Track label={t('timeline.audio')}>{bar(voiceStart, voiceEnd, colors.violet)}</Track>
          <Track label={t('timeline.captions')}>{bar(c.captions.enabled ? voiceStart : 0, c.captions.enabled ? voiceEnd : 0, '#6D4BD8')}</Track>
          <Track label={t('timeline.background')}>{bar(0, D, '#3F3F4E')}</Track>
          <Track label={t('timeline.music')}>{c.music ? bar(0, D, '#0EA5E9') : bar(0, 0, 'transparent')}</Track>
          <Track label={t('timeline.logo')}>{c.logo ? bar(c.logo.showFrom, c.logo.showUntil ?? D, '#A1A1AA') : bar(0, 0, 'transparent')}</Track>
        </Card>

        <Txt variant="overline" style={{ marginTop: space(6) }}>{t('timeline.audio')}</Txt>
        <SliderRow label={t('timeline.volume')} value={c.voice.volume} min={0} max={2} step={0.05} onChange={(volume) => up((x) => ({ ...x, voice: { ...x.voice, volume } }))} format={(v) => `${Math.round(v * 100)}%`} />
        <SliderRow label={t('timeline.delay')} value={c.voice.delaySec} min={0} max={5} step={0.1} onChange={(delaySec) => up((x) => ({ ...x, voice: { ...x.voice, delaySec } }))} format={(v) => `${v.toFixed(1)} s`} />
        <SliderRow label={t('timeline.padEnd')} value={c.padEndSec} min={0} max={5} step={0.1} onChange={(padEndSec) => up((x) => ({ ...x, padEndSec }))} format={(v) => `${v.toFixed(1)} s`} />
        <SwitchRow label={t('studio.fadeIn')} value={c.intro === 'fade-in'} onChange={(v) => up((x) => ({ ...x, intro: v ? 'fade-in' : 'none' }))} />
        <SwitchRow label={t('studio.fadeOut')} value={c.outro === 'fade-out'} onChange={(v) => up((x) => ({ ...x, outro: v ? 'fade-out' : 'none' }))} />

        {c.background.type === 'video' ? (
          <>
            <Txt variant="overline" style={{ marginTop: space(6) }}>{t('timeline.background')}</Txt>
            <SliderRow label={t('timeline.trimStart')} value={c.background.trimStart} min={0} max={60} step={0.5} onChange={(trimStart) => up((x) => ({ ...x, background: { ...x.background, trimStart } }))} format={(v) => `${v.toFixed(1)} s`} />
            <SwitchRow label={t('studio.loop')} value={c.background.loop} onChange={(loop) => up((x) => ({ ...x, background: { ...x.background, loop } }))} />
          </>
        ) : null}

        <Txt variant="overline" style={{ marginTop: space(6) }}>{t('timeline.music')}</Txt>
        {c.music ? (
          <>
            <SliderRow label={t('timeline.volume')} value={c.music.volume} min={0} max={1} step={0.01} onChange={(volume) => up((x) => ({ ...x, music: { ...x.music!, volume } }))} format={(v) => `${Math.round(v * 100)}%`} />
            <SliderRow label={t('timeline.fadeIn')} value={c.music.fadeInSec} min={0} max={5} step={0.1} onChange={(fadeInSec) => up((x) => ({ ...x, music: { ...x.music!, fadeInSec } }))} format={(v) => `${v.toFixed(1)} s`} />
            <SliderRow label={t('timeline.fadeOut')} value={c.music.fadeOutSec} min={0} max={8} step={0.1} onChange={(fadeOutSec) => up((x) => ({ ...x, music: { ...x.music!, fadeOutSec } }))} format={(v) => `${v.toFixed(1)} s`} />
            <SwitchRow label={t('timeline.ducking')} value={c.music.ducking} onChange={(ducking) => up((x) => ({ ...x, music: { ...x.music!, ducking } }))} />
            <Button title={t('timeline.remove')} variant="danger" small onPress={() => up((x) => ({ ...x, music: null }))} />
          </>
        ) : (
          <Button title={t('timeline.addMusic')} variant="secondary" icon="musical-notes-outline" loading={busy === 'music'} onPress={addMusic} style={{ marginTop: space(2) }} />
        )}

        <Txt variant="overline" style={{ marginTop: space(6) }}>{t('timeline.logo')}</Txt>
        {c.logo ? (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: space(2) }}>
              {LOGO_POSITIONS.map((p) => (
                <Chip key={p} label={t(`pos.${p}`)} selected={c.logo!.position === p} onPress={() => up((x) => ({ ...x, logo: { ...x.logo!, position: p } }))} />
              ))}
            </View>
            <SliderRow label={t('studio.size')} value={c.logo.scale} min={0.05} max={0.5} step={0.01} onChange={(scale) => up((x) => ({ ...x, logo: { ...x.logo!, scale } }))} format={(v) => `${Math.round(v * 100)}%`} />
            <SliderRow label={t('studio.opacity')} value={c.logo.opacity} min={0.1} max={1} step={0.05} onChange={(opacity) => up((x) => ({ ...x, logo: { ...x.logo!, opacity } }))} format={(v) => `${Math.round(v * 100)}%`} />
            <SliderRow label={t('timeline.showFrom')} value={c.logo.showFrom} min={0} max={D} step={0.1} onChange={(showFrom) => up((x) => ({ ...x, logo: { ...x.logo!, showFrom } }))} format={(v) => `${v.toFixed(1)} s`} />
            <SliderRow
              label={t('timeline.showUntil')}
              value={c.logo.showUntil ?? D}
              min={0}
              max={D}
              step={0.1}
              onChange={(v) => up((x) => ({ ...x, logo: { ...x.logo!, showUntil: v >= D - 0.05 ? null : v } }))}
              format={(v) => `${v.toFixed(1)} s`}
            />
            <Button title={t('timeline.remove')} variant="danger" small onPress={() => up((x) => ({ ...x, logo: null }))} />
          </>
        ) : (
          <Button title={t('timeline.addLogo')} variant="secondary" icon="ribbon-outline" loading={busy === 'logo'} onPress={addLogo} style={{ marginTop: space(2) }} />
        )}

        <Button title={t('studio.export')} icon="share-outline" style={{ marginTop: space(8) }} onPress={() => router.push(`/studio/${projectId}/export`)} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Track({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Txt variant="caption" style={{ width: 86 }} numberOfLines={1}>{label}</Txt>
      <View style={{ borderRadius: radius.sm }}>{children}</View>
    </View>
  );
}
