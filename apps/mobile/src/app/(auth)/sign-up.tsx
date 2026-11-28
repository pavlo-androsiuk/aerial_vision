import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { Link } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { AuthTokens, registerSchema, zodFieldErrors } from '@vox/shared';
import { Button, Header, Screen, TextField, Txt } from '../../components/ui';
import { SocialButtons } from '../../components/SocialButtons';
import { api, ApiError } from '../../lib/api';
import { errorMessage, localizeFieldErrors } from '../../lib/errors';
import { config } from '../../lib/config';
import { useAuth } from '../../stores/auth';
import { useSettings } from '../../stores/settings';
import { useT } from '../../i18n';
import { colors, space } from '../../theme';

function Check({ value, onChange, label, link }: { value: boolean; onChange: (v: boolean) => void; label: string; link?: string }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: value }} onPress={() => onChange(!value)} style={{ flexDirection: 'row', gap: 10, marginBottom: space(3), alignItems: 'flex-start' }}>
      <Ionicons name={value ? 'checkbox' : 'square-outline'} size={22} color={value ? colors.violetBright : colors.muted} />
      <Txt variant="label" style={{ flex: 1, lineHeight: 19 }}>
        {label}
      </Txt>
      {link ? (
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(link)} hitSlop={8}>
          <Ionicons name="document-text-outline" size={18} color={colors.violetBright} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

export default function SignUp() {
  const t = useT();
  const signIn = useAuth((s) => s.signIn);
  const appLanguage = useSettings((s) => s.appLanguage);
  const [form, setForm] = useState({ displayName: '', email: '', password: '', acceptTerms: false, acceptPrivacy: false, marketingConsent: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm({ ...form, [k]: v });

  async function submit() {
    setError(null);
    const parsed = registerSchema.safeParse({ ...form, displayName: form.displayName || undefined, appLanguage });
    if (!parsed.success) {
      setErrors(localizeFieldErrors(zodFieldErrors(parsed.error)));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const tokens = await api<AuthTokens>('/auth/register', { body: parsed.data, auth: false });
      await signIn(tokens);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VALIDATION_ERROR' && e.details) setErrors(localizeFieldErrors(e.details as Record<string, string>));
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('auth.signUp')} />
      <TextField label={t('auth.name')} value={form.displayName} onChangeText={(v) => set('displayName', v)} autoCapitalize="words" autoComplete="name" error={errors.displayName} />
      <TextField label={t('auth.email')} value={form.email} onChangeText={(v) => set('email', v)} keyboardType="email-address" autoComplete="email" error={errors.email} />
      <TextField label={t('auth.password')} value={form.password} onChangeText={(v) => set('password', v)} secure autoComplete="new-password" textContentType="newPassword" hint={t('auth.passwordHint')} error={errors.password} />
      <Check value={form.acceptTerms} onChange={(v) => set('acceptTerms', v)} label={t('auth.terms')} link={config.termsUrl} />
      {errors.acceptTerms ? <Txt variant="caption" color={colors.danger}>{errors.acceptTerms}</Txt> : null}
      <Check value={form.acceptPrivacy} onChange={(v) => set('acceptPrivacy', v)} label={t('auth.privacy')} link={config.privacyUrl} />
      {errors.acceptPrivacy ? <Txt variant="caption" color={colors.danger}>{errors.acceptPrivacy}</Txt> : null}
      <Check value={form.marketingConsent} onChange={(v) => set('marketingConsent', v)} label={t('auth.marketing')} />
      {error ? <Txt color={colors.danger} style={{ marginVertical: space(2) }}>{error}</Txt> : null}
      <Button title={t('auth.signUp')} onPress={submit} loading={busy} style={{ marginTop: space(2) }} />
      <SocialButtons />
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: space(6) }}>
        <Txt variant="label">{t('auth.haveAccount')}</Txt>
        <Link href="/(auth)/sign-in" asChild>
          <Pressable accessibilityRole="link">
            <Txt variant="label" color={colors.violetBright}>{t('auth.signIn')}</Txt>
          </Pressable>
        </Link>
      </View>
    </Screen>
  );
}
