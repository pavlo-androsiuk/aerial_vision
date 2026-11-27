import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { LANGUAGE_META, LanguageCode } from '@vox/shared';
import { Badge, Button, Card, Header, Loading, Screen, Section, Txt } from '../../components/ui';
import { api } from '../../lib/api';
import type { Voice } from '../../lib/types';
import { useSamplePlayer } from '../../hooks/useSamplePlayer';
import { useEditor } from '../../stores/editor';
import { useSettings } from '../../stores/settings';
import { useT } from '../../i18n';
import { colors, space } from '../../theme';

/** Voice preview: sample playback, description and what the voice supports. */
export default function VoicePreview() {
  const t = useT();
  const router = useRouter();
  const lang = useSettings((s) => s.appLanguage);
  const { id } = useLocalSearchParams<{ id: string }>();
  const voice = useQuery({ queryKey: ['voice', id], queryFn: () => api<Voice>(`/voices/${id}`) });
  const sample = useQuery({ queryKey: ['voice-sample-text', id], queryFn: () => api<{ url: string; text: string }>(`/voices/${id}/sample`), staleTime: 30 * 60_000 });
  const player = useSamplePlayer();
  const setVoice = useEditor((s) => s.setVoice);
  const setLanguage = useEditor((s) => s.setLanguage);

  if (!voice.data) return <Screen>{voice.isLoading ? <Loading /> : <Header title={t('common.error')} />}</Screen>;
  const v = voice.data;
  const meta = LANGUAGE_META[v.language as LanguageCode];
  const caps = v.capabilities;

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={v.name} subtitle={`${meta.flag} ${v.locale} · ${v.profileLabel[lang]}`} />
      <Card gradient style={{ alignItems: 'center', paddingVertical: space(8), gap: space(4) }}>
        <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: colors.violetSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={v.gender === 'female' ? 'woman' : 'man'} size={44} color={colors.violetBright} />
        </View>
        <Button
          title={player.playingId === v.id ? t('common.pause') : t('voices.sample')}
          icon={player.playingId === v.id ? 'pause' : 'play'}
          loading={player.loadingId === v.id}
          onPress={() => void player.toggle(v.id)}
          small
        />
        {sample.data?.text ? <Txt variant="label" style={{ textAlign: 'center', fontStyle: 'italic', paddingHorizontal: space(4) }}>„{sample.data.text}”</Txt> : null}
      </Card>
      <Txt style={{ marginTop: space(4) }} color={colors.silver}>{v.description}</Txt>

      <Section title={t('voices.capabilities')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Badge label={caps.wordTimestamps === 'native' ? t('voices.exactSync') : t('voices.alignedSync')} tone="success" />
          {caps.speed ? <Badge label={`${t('editor.speed')} ${caps.speed.min}–${caps.speed.max}×`} /> : null}
          {caps.pitch ? <Badge label={t('editor.pitch')} /> : null}
          {caps.style ? <Badge label={t('editor.style')} /> : null}
          {caps.pauses !== 'none' ? <Badge label={t('editor.addPause')} /> : null}
          <Badge label={v.providerName} tone="violet" />
          <Badge label={v.tier.toUpperCase()} tone={v.tier === 'basic' ? 'default' : 'violet'} />
        </View>
      </Section>

      <Button
        title={v.locked ? (v.tier === 'premium' ? t('voices.lockedPremium') : t('voices.locked')) : t('voices.use')}
        icon={v.locked ? 'lock-closed' : 'checkmark'}
        style={{ marginTop: space(8) }}
        onPress={() => {
          if (v.locked) return router.push('/subscription');
          setLanguage(v.language as LanguageCode, v.language === 'en' ? v.locale : null);
          setVoice(v.id, v.defaultSettings);
          router.back();
        }}
      />
    </Screen>
  );
}
