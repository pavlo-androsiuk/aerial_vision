import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, EmptyState, Loading, Screen, Section, Txt } from '../../components/ui';
import { ProjectCard } from '../../components/ProjectCard';
import { useProjects } from '../../lib/queries';
import { useEditor } from '../../stores/editor';
import { useT } from '../../i18n';
import { colors, space } from '../../theme';

/** Video Studio entry: choose a project that already has a voice-over. */
export default function Studio() {
  const t = useT();
  const router = useRouter();
  const projects = useProjects();
  const reset = useEditor((s) => s.reset);
  const withVoice = (projects.data?.items ?? []).filter((p) => p.lastTtsJobId);

  return (
    <Screen>
      <Txt variant="title" style={{ marginTop: space(3) }}>{t('studio.title')}</Txt>
      <Txt color={colors.muted} style={{ marginTop: 4 }}>{t('studio.body')}</Txt>
      <Section title={t('studio.pick')}>
        {projects.isLoading ? (
          <Loading />
        ) : withVoice.length ? (
          <View style={{ gap: space(3) }}>
            {withVoice.map((p) => (
              <ProjectCard key={p.id} project={p} onPress={() => router.push(`/studio/${p.id}`)} />
            ))}
          </View>
        ) : (
          <EmptyState
            icon="film-outline"
            title={t('studio.noVoice')}
            action={t('home.newVoice')}
            onAction={() => {
              reset();
              router.push('/(tabs)/create');
            }}
          />
        )}
      </Section>
      {withVoice.length ? (
        <Button
          title={t('home.newVoice')}
          variant="secondary"
          icon="mic-outline"
          style={{ marginTop: space(6) }}
          onPress={() => {
            reset();
            router.push('/(tabs)/create');
          }}
        />
      ) : null}
    </Screen>
  );
}
