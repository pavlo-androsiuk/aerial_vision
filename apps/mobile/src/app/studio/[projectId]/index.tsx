import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ASPECT_RATIO_DIMENSIONS, ASPECT_RATIOS, AspectRatio } from '@vox/shared';
import { Banner, Button, Chip, Header, Loading, Txt } from '../../../components/ui';
import { StudioPreview } from '../../../components/StudioPreview';
import { SaveIndicator } from '../../../components/SaveIndicator';
import { useStudio } from '../../../hooks/useStudio';
import { useT } from '../../../i18n';
import { colors, radius, space } from '../../../theme';

/** Video Editor: live preview + format + entry points to background, captions, timeline and export. */
export default function VideoEditor() {
  const t = useT();
  const router = useRouter();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const studio = useStudio(projectId);
  const { width, height } = useWindowDimensions();
  const c = studio.composition;

  if (!c || studio.job.isLoading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <Loading />
      </SafeAreaView>
    );
  }
  const noVoice = !studio.job.data || studio.job.data.status !== 'COMPLETED';
  const dims = ASPECT_RATIO_DIMENSIONS[c.aspectRatio];
  const maxH = height * 0.48;
  const previewW = Math.min(width - space(10), (maxH * dims.width) / dims.height);

  const tools: { icon: keyof typeof Ionicons.glyphMap; label: string; href: string }[] = [
    { icon: 'image-outline', label: t('studio.background'), href: `/studio/${projectId}/background` },
    { icon: 'text-outline', label: t('studio.captions'), href: `/studio/${projectId}/subtitles` },
    { icon: 'git-commit-outline', label: t('studio.timeline'), href: `/studio/${projectId}/timeline` },
  ];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space(5), paddingBottom: space(12) }}>
        <Header title={studio.project.data?.title ?? t('studio.title')} right={<SaveIndicator state={studio.saveState} />} />
        {noVoice ? (
          <Banner tone="warning" text={t('studio.noVoice')} action={t('home.newVoice')} onAction={() => router.push('/(tabs)/create')} />
        ) : (
          <StudioPreview studio={studio} width={previewW} />
        )}
        {studio.job.data?.syncAccuracy === 'estimated' ? <Banner tone="warning" text={t('player.sync.estimated')} /> : null}

        <Txt variant="overline" style={{ marginTop: space(6), marginBottom: space(2) }}>{t('studio.format')}</Txt>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {ASPECT_RATIOS.map((a: AspectRatio) => (
            <Chip key={a} label={`${a} · ${ASPECT_RATIO_DIMENSIONS[a].label}`} selected={c.aspectRatio === a} onPress={() => studio.update((x) => ({ ...x, aspectRatio: a }))} />
          ))}
        </ScrollView>

        <View style={{ flexDirection: 'row', gap: space(3), marginTop: space(5) }}>
          {tools.map((tool) => (
            <Pressable
              key={tool.href}
              onPress={() => router.push(tool.href as never)}
              accessibilityRole="button"
              style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 8, paddingVertical: space(4), borderRadius: radius.lg, backgroundColor: pressed ? colors.surface2 : colors.surface, borderWidth: 1, borderColor: colors.lineSoft })}
            >
              <Ionicons name={tool.icon} size={24} color={colors.violetBright} />
              <Txt variant="label" color={colors.text}>{tool.label}</Txt>
            </Pressable>
          ))}
        </View>

        <Button title={t('studio.export')} icon="share-outline" style={{ marginTop: space(6) }} disabled={noVoice} onPress={() => router.push(`/studio/${projectId}/export`)} />
      </ScrollView>
    </SafeAreaView>
  );
}
