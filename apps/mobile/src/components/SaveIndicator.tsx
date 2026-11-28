import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Txt } from './ui';
import type { SaveState } from '../hooks/useStudio';
import { useT } from '../i18n';
import { colors } from '../theme';

export function SaveIndicator({ state }: { state: SaveState }) {
  const t = useT();
  const map: Record<SaveState, { icon: keyof typeof Ionicons.glyphMap; color: string; label: string }> = {
    saved: { icon: 'cloud-done-outline', color: colors.success, label: t('common.saved') },
    saving: { icon: 'cloud-upload-outline', color: colors.muted, label: '…' },
    pending: { icon: 'ellipsis-horizontal', color: colors.muted, label: '…' },
    offline: { icon: 'cloud-offline-outline', color: colors.warning, label: t('common.offlineShort') },
    conflict: { icon: 'git-compare-outline', color: colors.warning, label: t('errors.VERSION_CONFLICT') },
  };
  const s = map[state];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessibilityLabel={s.label}>
      <Ionicons name={s.icon} size={16} color={s.color} />
      {state === 'conflict' || state === 'offline' ? <Txt variant="caption" color={s.color}>{s.label}</Txt> : null}
    </View>
  );
}
