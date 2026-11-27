import { useState } from 'react';
import { ActionSheetIOS, Alert, FlatList, Platform, RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { Badge, Banner, EmptyState, Loading, Segmented, TextField, Txt } from '../../components/ui';
import { ProjectCard } from '../../components/ProjectCard';
import { api } from '../../lib/api';
import { useProjects, useTtsJobs } from '../../lib/queries';
import { showError } from '../../lib/errors';
import type { Project } from '../../lib/types';
import { useEditor } from '../../stores/editor';
import { useT } from '../../i18n';
import { colors, space } from '../../theme';

/** Project history: saved projects and every generation (with retry/delete). */
export default function Projects() {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'projects' | 'history'>('projects');
  const projects = useProjects(q.trim() || undefined);
  const jobs = useTtsJobs();
  const loadFromProject = useEditor((s) => s.loadFromProject);

  const open = (p: Project) => {
    loadFromProject(p);
    router.push(p.lastTtsJobId ? `/studio/${p.id}` : '/(tabs)/create');
  };

  const actions = (p: Project) => {
    const run = async (i: number) => {
      try {
        if (i === 0) {
          loadFromProject(p);
          router.push('/(tabs)/create');
        } else if (i === 1) {
          await api(`/projects/${p.id}/duplicate`, { method: 'POST' });
        } else if (i === 2) {
          await api(`/projects/${p.id}`, { method: 'DELETE' });
        }
        void qc.invalidateQueries({ queryKey: ['projects'] });
      } catch (e) {
        showError(e);
      }
    };
    const options = [t('editor.title'), t('projects.duplicate'), t('common.delete'), t('common.cancel')];
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options, destructiveButtonIndex: 2, cancelButtonIndex: 3, title: p.title }, (i) => void (i < 3 && run(i)));
    } else {
      Alert.alert(p.title, undefined, [
        { text: options[0]!, onPress: () => void run(0) },
        { text: options[1]!, onPress: () => void run(1) },
        { text: options[2]!, style: 'destructive', onPress: () => void run(2) },
        { text: options[3]!, style: 'cancel' },
      ]);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <View style={{ padding: space(5), paddingBottom: 0, gap: space(3) }}>
        <Txt variant="title">{t('projects.title')}</Txt>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'projects', label: t('projects.title') },
            { value: 'history', label: t('projects.history') },
          ]}
        />
        {tab === 'projects' ? <TextField placeholder={t('projects.search')} value={q} onChangeText={setQ} returnKeyType="search" /> : null}
      </View>
      {tab === 'projects' ? (
        <FlatList
          data={projects.data?.items ?? []}
          keyExtractor={(p) => p.id}
          contentContainerStyle={{ padding: space(5), gap: space(3), paddingBottom: space(16) }}
          refreshControl={<RefreshControl tintColor={colors.violetBright} refreshing={projects.isRefetching} onRefresh={() => void projects.refetch()} />}
          ListHeaderComponent={projects.data && !projects.data.historyEnabled ? <Banner tone="info" text={t('plans.subtitle')} action={t('common.upgrade')} onAction={() => router.push('/subscription')} /> : undefined}
          ListEmptyComponent={projects.isLoading ? <Loading /> : <EmptyState icon="albums-outline" title={t('projects.empty')} body={t('home.empty')} />}
          renderItem={({ item }) => <ProjectCard project={item} onPress={() => open(item)} onLongPress={() => actions(item)} />}
        />
      ) : (
        <FlatList
          data={jobs.data?.items ?? []}
          keyExtractor={(j) => j.id}
          contentContainerStyle={{ padding: space(5), gap: space(2), paddingBottom: space(16) }}
          refreshControl={<RefreshControl tintColor={colors.violetBright} refreshing={jobs.isRefetching} onRefresh={() => void jobs.refetch()} />}
          ListEmptyComponent={jobs.isLoading ? <Loading /> : <EmptyState icon="time-outline" title={t('projects.empty')} />}
          renderItem={({ item }) => (
            <View style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: colors.lineSoft }} onTouchEnd={() => router.push(`/player/${item.id}`)}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Txt variant="label">{new Date(item.createdAt).toLocaleString()}</Txt>
                <Badge label={item.status} tone={item.status === 'COMPLETED' ? 'success' : item.status === 'FAILED' ? 'danger' : 'violet'} />
              </View>
              <Txt numberOfLines={2} style={{ marginTop: 6 }}>{item.textPreview}</Txt>
              <Txt variant="caption" style={{ marginTop: 4 }}>
                {item.language.toUpperCase()} · {item.billableChars} {t('editor.chars')} · {item.credits} {t('common.credits')}
                {item.durationSec ? ` · ${Math.round(item.durationSec)} s` : ''}
              </Txt>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}
