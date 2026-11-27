import { useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Chip, IconName, Txt } from '../components/ui';
import { AppLanguage, StringKey, useT } from '../i18n';
import { useSettings } from '../stores/settings';
import { useAuth } from '../stores/auth';
import { colors, gradients, radius, space } from '../theme';

const SLIDES: { icon: IconName; title: StringKey; body: StringKey }[] = [
  { icon: 'mic', title: 'onboarding.1.title', body: 'onboarding.1.body' },
  { icon: 'text', title: 'onboarding.2.title', body: 'onboarding.2.body' },
  { icon: 'film', title: 'onboarding.3.title', body: 'onboarding.3.body' },
];

export default function Onboarding() {
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const [listH, setListH] = useState(0);
  const list = useRef<FlatList>(null);
  const router = useRouter();
  const t = useT();
  const { appLanguage, setAppLanguage, completeOnboarding } = useSettings();
  const signedIn = useAuth((s) => s.status === 'signedIn');

  const finish = () => {
    completeOnboarding();
    router.replace(signedIn ? '/(tabs)' : '/(auth)/sign-up');
  };
  const next = () => {
    if (index >= SLIDES.length - 1) return finish();
    list.current?.scrollToIndex({ index: index + 1 });
    setIndex(index + 1);
  };

  return (
    <LinearGradient colors={gradients.hero} style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }}>
        <View style={styles.top}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {(['pl', 'uk', 'en'] as AppLanguage[]).map((l) => (
              <Chip key={l} label={l.toUpperCase()} selected={appLanguage === l} onPress={() => setAppLanguage(l)} />
            ))}
          </View>
          <Pressable onPress={finish} accessibilityRole="button">
            <Txt variant="label">{t('common.continue')} ›</Txt>
          </Pressable>
        </View>
        <FlatList
          ref={list}
          style={{ flex: 1 }}
          onLayout={(e) => setListH(e.nativeEvent.layout.height)}
          data={SLIDES}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(s) => s.title}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => (
            <View style={{ width, height: listH || undefined, paddingHorizontal: space(8), justifyContent: 'center' }}>
              <View style={styles.icon}>
                <Ionicons name={item.icon} size={44} color={colors.violetBright} />
              </View>
              <Txt variant="display" style={{ marginTop: space(8) }}>{t(item.title)}</Txt>
              <Txt variant="body" color={colors.muted} style={{ marginTop: space(3), fontSize: 16, lineHeight: 24 }}>
                {t(item.body)}
              </Txt>
            </View>
          )}
        />
        <View style={{ paddingHorizontal: space(6), paddingBottom: space(6), gap: space(5) }}>
          <View style={styles.dots}>
            {SLIDES.map((_, i) => (
              <View key={i} style={[styles.dot, i === index && styles.dotActive]} />
            ))}
          </View>
          <Button title={index === SLIDES.length - 1 ? t('onboarding.start') : t('common.continue')} onPress={next} icon="arrow-forward" />
        </View>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space(5), paddingTop: space(2) },
  icon: { width: 96, height: 96, borderRadius: radius.xl, backgroundColor: colors.violetSoft, borderWidth: 1, borderColor: '#4C2F94', alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.line },
  dotActive: { width: 24, backgroundColor: colors.violetBright },
});
