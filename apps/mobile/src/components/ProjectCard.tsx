import { View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LANGUAGE_META, LanguageCode } from '@vox/shared';
import { Card, Txt } from './ui';
import type { Project } from '../lib/types';
import { colors, radius } from '../theme';
import { useT } from '../i18n';

export function ProjectCard({ project, onPress, onLongPress }: { project: Project; onPress: () => void; onLongPress?: () => void }) {
  const lang = LANGUAGE_META[project.language as LanguageCode];
  const t = useT();
  return (
    <Card onPress={onPress} style={{ flexDirection: 'row', gap: 14, alignItems: 'center', padding: 12 }}>
      <View
        style={{ width: 56, height: 72, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surface3, alignItems: 'center', justifyContent: 'center' }}
        accessible={false}
      >
        {project.thumbnailUrl ? (
          <Image source={{ uri: project.thumbnailUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
        ) : (
          <Ionicons name={project.lastTtsJobId ? 'musical-notes' : 'document-text-outline'} size={22} color={colors.violetBright} />
        )}
      </View>
      <View style={{ flex: 1 }}>
        <Txt variant="heading" numberOfLines={1}>{project.title}</Txt>
        <Txt variant="caption" numberOfLines={2} style={{ marginTop: 2 }}>
          {project.text ? project.text.slice(0, 90) : '—'}
        </Txt>
        <Txt variant="caption" style={{ marginTop: 4 }}>
          {lang?.flag} {lang?.nativeLabel} · {new Date(project.updatedAt).toLocaleDateString()}
        </Txt>
      </View>
      {onLongPress ? <Ionicons name="ellipsis-horizontal" size={18} color={colors.faint} onPress={onLongPress} accessibilityLabel={t('common.more')} /> : <Ionicons name="chevron-forward" size={18} color={colors.faint} />}
    </Card>
  );
}
