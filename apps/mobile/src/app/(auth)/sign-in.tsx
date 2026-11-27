import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Link } from 'expo-router';
import type { AuthTokens } from '@vox/shared';
import { Button, Screen, TextField, Txt } from '../../components/ui';
import { SocialButtons } from '../../components/SocialButtons';
import { Brand } from '../../components/Brand';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useAuth } from '../../stores/auth';
import { useT } from '../../i18n';
import { colors, space } from '../../theme';

export default function SignIn() {
  const t = useT();
  const signIn = useAuth((s) => s.signIn);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const tokens = await api<AuthTokens>('/auth/login', { body: { email: email.trim(), password }, auth: false });
      await signIn(tokens);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Brand style={{ marginTop: space(10), marginBottom: space(8) }} />
      <Txt variant="display">{t('auth.signIn')}</Txt>
      <View style={{ height: space(6) }} />
      <TextField label={t('auth.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" />
      <TextField label={t('auth.password')} value={password} onChangeText={setPassword} secure autoComplete="current-password" textContentType="password" onSubmitEditing={submit} />
      <Link href="/(auth)/forgot-password" asChild>
        <Pressable accessibilityRole="link" style={{ alignSelf: 'flex-end', marginBottom: space(4) }}>
          <Txt variant="label" color={colors.violetBright}>{t('auth.forgot')}</Txt>
        </Pressable>
      </Link>
      {error ? <Txt color={colors.danger} style={{ marginBottom: space(3) }}>{error}</Txt> : null}
      <Button title={t('auth.signIn')} onPress={submit} loading={busy} disabled={!email || !password} />
      <SocialButtons />
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: space(8) }}>
        <Txt variant="label">{t('auth.noAccount')}</Txt>
        <Link href="/(auth)/sign-up" asChild>
          <Pressable accessibilityRole="link">
            <Txt variant="label" color={colors.violetBright}>{t('auth.signUp')}</Txt>
          </Pressable>
        </Link>
      </View>
    </Screen>
  );
}
