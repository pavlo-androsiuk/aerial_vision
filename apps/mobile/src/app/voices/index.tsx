import { useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LANGUAGE_META } from '@vox/shared';
import { Chip, EmptyState, Header, Loading } from '../../components/ui';
import { VoiceRow } from '../../components/VoiceRow';
import { useVoices } from '../../lib/queries';
import { useSamplePlayer } from '../../hooks/useSamplePlayer';
import { useEditor } from '../../stores/editor';
import { useT } from '../../i18n';
import { colors, space } from '../../theme';

/** Voice library for the selected language: filter by gender/profile/accent, play samples, pick. */
export default function VoiceLibrary() {
  const t = useT();
  const router = useRouter();
  const { language, locale, voiceId, setVoice, setLanguage } = useEditor();
  const voices = useVoices(language);
  const sample = useSamplePlayer();
  const [gender, setGender] = useState<'all' | 'female' | 'male'>('all');
  const [profile, setProfile] = useState<'all' | 'news' | 'calm' | 'commercial'>('all');

  const list = (voices.data ?? []).filter(
    (v) => (gender === 'all' || v.gender === gender) && (profile === 'all' || v.profile === profile) && (!locale || v.locale === locale),
  );
  const meta = LANGUAGE_META[language];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      <View style={{ paddingHorizontal: space(5) }}>
        <Header title={t('voices.title')} subtitle={`${meta.flag} ${meta.nativeLabel}`} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: space(2) }}>
          {(['pl', 'uk', 'en'] as const).map((l) => (
            <Chip key={l} label={`${LANGUAGE_META[l].flag} ${l.toUpperCase()}`} selected={language === l} onPress={() => setLanguage(l)} />
          ))}
          {language === 'en'
            ? (['en-US', 'en-GB'] as const).map((loc) => <Chip key={loc} label={loc === 'en-US' ? 'US' : 'UK'} selected={locale === loc} onPress={() => setLanguage('en', locale === loc ? null : loc)} />)
            : null}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: space(3) }}>
          <Chip label={t('voices.all')} selected={gender === 'all'} onPress={() => setGender('all')} />
          <Chip label={t('editor.female')} icon="woman-outline" selected={gender === 'female'} onPress={() => setGender('female')} />
          <Chip label={t('editor.male')} icon="man-outline" selected={gender === 'male'} onPress={() => setGender('male')} />
          {(['news', 'calm', 'commercial'] as const).map((p) => (
            <Chip key={p} label={t(`voices.profile.${p}`)} selected={profile === p} onPress={() => setProfile(profile === p ? 'all' : p)} />
          ))}
        </ScrollView>
      </View>
      <FlatList
        data={list}
        keyExtractor={(v) => v.id}
        contentContainerStyle={{ padding: space(5), paddingTop: 0, gap: space(2.5) }}
        ListEmptyComponent={voices.isLoading ? <Loading /> : <EmptyState icon="mic-off-outline" title={t('common.error')} />}
        renderItem={({ item }) => (
          <VoiceRow
            voice={item}
            selected={item.id === voiceId}
            playing={sample.playingId === item.id}
            onPlay={() => void sample.toggle(item.id)}
            onPress={() => {
              if (item.locked) return router.push('/subscription');
              setVoice(item.id, item.defaultSettings);
              router.back();
            }}
          />
        )}
      />
    </SafeAreaView>
  );
}
