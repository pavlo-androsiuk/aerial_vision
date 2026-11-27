import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LANGUAGE_META, LanguageCode, LANGUAGES } from '@vox/shared';
import { Card, Header, Screen, Txt } from '../components/ui';
import { useEditor } from '../stores/editor';
import { useT } from '../i18n';
import { colors, space } from '../theme';

const ACCENTS: Record<string, string> = { 'en-US': 'American English', 'en-GB': 'British English' };

/** Language selector (with US/UK accent choice for English). */
export default function LanguageSelector() {
  const t = useT();
  const router = useRouter();
  const { language, locale, setLanguage } = useEditor();

  const choose = (l: LanguageCode, loc: string | null) => {
    setLanguage(l, loc);
    router.back();
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={t('lang.title')} subtitle={t('lang.body')} />
      <View style={{ gap: space(3), marginTop: space(2) }}>
        {LANGUAGES.map((l) => {
          const m = LANGUAGE_META[l];
          return (
            <Card key={l} style={{ padding: 0 }}>
              <Pressable onPress={() => choose(l, null)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: space(4) }} accessibilityRole="radio" accessibilityState={{ checked: language === l && !locale }}>
                <Txt style={{ fontSize: 28 }}>{m.flag}</Txt>
                <View style={{ flex: 1 }}>
                  <Txt variant="heading">{m.nativeLabel}</Txt>
                  <Txt variant="caption">{m.label}</Txt>
                </View>
                {language === l ? <Ionicons name="checkmark-circle" size={22} color={colors.violetBright} /> : null}
              </Pressable>
              {m.locales.length > 1 ? (
                <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: space(4), paddingBottom: space(4) }}>
                  {m.locales.map((loc) => (
                    <Pressable
                      key={loc}
                      onPress={() => choose(l, loc)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: locale === loc }}
                      style={{ flex: 1, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: locale === loc ? '#4C2F94' : colors.line, backgroundColor: locale === loc ? colors.violetSoft : colors.surface2 }}
                    >
                      <Txt variant="label" color={colors.text}>{loc === 'en-US' ? '🇺🇸' : '🇬🇧'} {ACCENTS[loc]}</Txt>
                      <Txt variant="caption">{t('lang.accent')}</Txt>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </Card>
          );
        })}
      </View>
    </Screen>
  );
}
