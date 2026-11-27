import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Txt } from './ui';
import type { Voice } from '../lib/types';
import { useSettings } from '../stores/settings';
import { useT } from '../i18n';
import { colors, radius, space } from '../theme';

export function VoiceRow({ voice, selected, playing, onPlay, onPress }: { voice: Voice; selected?: boolean; playing?: boolean; onPlay: () => void; onPress: () => void }) {
  const lang = useSettings((s) => s.appLanguage);
  const t = useT();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${voice.name}, ${voice.profileLabel[lang]}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space(3),
        padding: space(3.5),
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: selected ? '#4C2F94' : colors.lineSoft,
        backgroundColor: selected ? colors.violetSoft : pressed ? colors.surface2 : colors.surface,
      })}
    >
      <Pressable onPress={onPlay} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('voices.sample')} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface3, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={playing ? 'pause' : 'play'} size={18} color={colors.violetBright} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Txt variant="heading">{voice.name}</Txt>
          <Txt variant="caption">{voice.gender === 'female' ? '♀' : '♂'} · {voice.locale}</Txt>
        </View>
        <Txt variant="label">{voice.profileLabel[lang]}</Txt>
        <Txt variant="caption" numberOfLines={1}>{voice.description}</Txt>
      </View>
      {voice.locked ? <Badge label={voice.tier === 'premium' ? 'BUSINESS' : 'PRO'} tone="violet" /> : selected ? <Ionicons name="checkmark-circle" size={22} color={colors.violetBright} /> : null}
    </Pressable>
  );
}
