import { useRef, useState } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { ASPECT_RATIO_DIMENSIONS, BACKGROUND_ANIMATIONS, VideoComposition } from '@vox/shared';
import { Banner, Chip, Header, Loading, Section, Segmented, SliderRow, Txt } from '../../../components/ui';
import { StudioPreview } from '../../../components/StudioPreview';
import { SaveIndicator } from '../../../components/SaveIndicator';
import { useStudio } from '../../../hooks/useStudio';
import { uploadFile } from '../../../lib/api';
import { keys } from '../../../lib/queries';
import { isPlanError, showError } from '../../../lib/errors';
import type { Media } from '../../../lib/types';
import { useT } from '../../../i18n';
import { colors, radius, space } from '../../../theme';

const COLORS = ['#101014', '#1B1030', '#0B1A2B', '#2A0F1C', '#0F2418', '#F4F4F5'];

/** Background selector: library, own photo/video, colour; crop by dragging, zoom, motion, dim, blur. */
export default function BackgroundSelector() {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const studio = useStudio(projectId);
  const { width, height } = useWindowDimensions();
  const [uploading, setUploading] = useState(false);
  const panStart = useRef<{ x: number; y: number } | null>(null);
  const c = studio.composition;
  if (!c) return <Loading />;
  const bg = c.background;
  const canCustom = !!studio.plan?.customBackgrounds;
  const dims = ASPECT_RATIO_DIMENSIONS[c.aspectRatio];
  const previewW = Math.min(width - space(10), (height * 0.42 * dims.width) / dims.height);
  const setBg = (patch: Partial<VideoComposition['background']>) => studio.update((x) => ({ ...x, background: { ...x.background, ...patch } }));

  async function pick(kind: 'images' | 'videos') {
    if (!canCustom) return router.push('/subscription');
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: kind, quality: 0.9, videoMaxDuration: 600, allowsEditing: kind === 'images' });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    setUploading(true);
    try {
      const m = await uploadFile<Media>('/media', { uri: a.uri, name: a.fileName ?? (kind === 'images' ? 'background.jpg' : 'background.mp4'), type: a.mimeType ?? (kind === 'images' ? 'image/jpeg' : 'video/mp4') }, { kind: kind === 'images' ? 'IMAGE' : 'VIDEO' });
      await qc.invalidateQueries({ queryKey: keys.media() });
      setBg({ type: kind === 'images' ? 'image' : 'video', mediaId: m.id, libraryId: null, zoom: 1, offsetX: 0, offsetY: 0, trimStart: 0 });
    } catch (e) {
      if (isPlanError(e)) router.push('/subscription');
      showError(e);
    } finally {
      setUploading(false);
    }
  }

  // Drag to reframe: convert finger movement into normalized pan offsets.
  const onPan = (dx: number, dy: number, done: boolean) => {
    if (bg.type === 'color') return;
    if (!panStart.current) panStart.current = { x: bg.offsetX, y: bg.offsetY };
    const z = Math.max(bg.zoom, 1.05);
    const nx = clamp(panStart.current.x - (dx / (previewW / 2)) / (z - 1 || 0.05) * 0.5);
    const ny = clamp(panStart.current.y - (dy / ((previewW * dims.height) / dims.width / 2)) / (z - 1 || 0.05) * 0.5);
    setBg({ offsetX: nx, offsetY: ny });
    if (done) panStart.current = null;
  };

  const library = studio.library.data ?? [];
  const ownMedia = (studio.media.data ?? []).filter((m) => m.kind === 'IMAGE' || m.kind === 'VIDEO');

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space(5), paddingBottom: space(12) }}>
        <Header title={t('bg.title')} right={<SaveIndicator state={studio.saveState} />} />
        {studio.job.data?.status === 'COMPLETED' ? <StudioPreview studio={studio} width={previewW} onPan={onPan} /> : null}
        {bg.type !== 'color' ? <Txt variant="caption" style={{ textAlign: 'center', marginTop: space(2) }}>{t('studio.panHint')}</Txt> : null}

        <Section title={t('bg.library')}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {library.map((b) => (
              <Thumb
                key={b.id}
                uri={b.thumbnailUrl ?? b.url}
                label={b.name}
                video={b.kind === 'VIDEO'}
                locked={b.locked}
                selected={bg.type === 'library' && bg.libraryId === b.id}
                onPress={() => (b.locked ? router.push('/subscription') : setBg({ type: 'library', libraryId: b.id, mediaId: null, zoom: 1, offsetX: 0, offsetY: 0 }))}
              />
            ))}
          </ScrollView>
        </Section>

        <Section title={`${t('bg.photo')} / ${t('bg.video')}`}>
          {!canCustom ? <Banner tone="info" text={t('bg.proOnly')} action={t('common.upgrade')} onAction={() => router.push('/subscription')} /> : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Chip icon="image-outline" label={uploading ? t('bg.uploading') : t('bg.photo')} onPress={() => void pick('images')} locked={!canCustom} />
            <Chip icon="videocam-outline" label={t('bg.video')} onPress={() => void pick('videos')} locked={!canCustom} />
          </View>
          {ownMedia.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, marginTop: space(3) }}>
              {ownMedia.map((m) => (
                <Thumb
                  key={m.id}
                  uri={m.thumbnailUrl ?? m.url}
                  video={m.kind === 'VIDEO'}
                  selected={bg.mediaId === m.id}
                  onPress={() => setBg({ type: m.kind === 'VIDEO' ? 'video' : 'image', mediaId: m.id, libraryId: null })}
                />
              ))}
            </ScrollView>
          ) : null}
        </Section>

        <Section title={t('bg.color')}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {COLORS.map((col) => (
              <Pressable
                key={col}
                accessibilityRole="button"
                accessibilityLabel={col}
                onPress={() => setBg({ type: 'color', color: col, mediaId: null, libraryId: null })}
                style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: col, borderWidth: 2, borderColor: bg.type === 'color' && bg.color === col ? colors.violetBright : colors.line }}
              />
            ))}
          </View>
        </Section>

        {bg.type !== 'color' ? (
          <Section title={t('studio.position')}>
            <Segmented
              value={bg.fit}
              onChange={(fit) => setBg({ fit })}
              options={[
                { value: 'cover', label: t('studio.cover') },
                { value: 'contain', label: t('studio.contain') },
              ]}
            />
            <SliderRow label={t('studio.zoom')} value={bg.zoom} min={1} max={3} step={0.05} onChange={(zoom) => setBg({ zoom })} format={(v) => `${v.toFixed(2)}×`} />
            <SliderRow label={t('studio.dim')} value={bg.dim} min={0} max={0.8} step={0.05} onChange={(dim) => setBg({ dim })} format={(v) => `${Math.round(v * 100)}%`} />
            <SliderRow label={t('studio.blur')} value={bg.blur} min={0} max={30} step={1} onChange={(blur) => setBg({ blur })} format={(v) => `${v}`} />
            <Txt variant="label" style={{ marginTop: space(2), marginBottom: space(2) }}>{t('studio.animation')}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {BACKGROUND_ANIMATIONS.filter((a) => bg.type !== 'video' || !a.startsWith('zoom')).map((a) => (
                <Chip key={a} label={t(`anim.${a}`)} selected={bg.animation === a} onPress={() => setBg({ animation: a })} />
              ))}
            </View>
          </Section>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Thumb({ uri, label, video, locked, selected, onPress }: { uri: string; label?: string; video?: boolean; locked?: boolean; selected?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label ?? 'media'} style={{ width: 84 }}>
      <View style={{ width: 84, height: 140, borderRadius: radius.md, overflow: 'hidden', borderWidth: 2, borderColor: selected ? colors.violetBright : colors.line }}>
        <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
        {video ? <Ionicons name="videocam" size={14} color="#fff" style={{ position: 'absolute', right: 6, top: 6 }} /> : null}
        {locked ? (
          <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="lock-closed" size={18} color="#fff" />
          </View>
        ) : null}
      </View>
      {label ? <Txt variant="caption" numberOfLines={1} style={{ marginTop: 4 }}>{label}</Txt> : null}
    </Pressable>
  );
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v));
