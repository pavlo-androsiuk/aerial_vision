import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import type { AuthTokens } from '@vox/shared';
import { Button, Txt } from './ui';
import { api } from '../lib/api';
import { appleSignInAvailable, signInWithApple, signInWithGoogle } from '../lib/native';
import { showError } from '../lib/errors';
import { useAuth } from '../stores/auth';
import { useT } from '../i18n';
import { colors, space } from '../theme';

/** Sign in with Apple (iOS) and Google. Identity tokens are verified by the API, never trusted on device. */
export function SocialButtons() {
  const t = useT();
  const signIn = useAuth((s) => s.signIn);
  const [apple, setApple] = useState(false);
  const [busy, setBusy] = useState<'apple' | 'google' | null>(null);
  useEffect(() => {
    void appleSignInAvailable().then(setApple);
  }, []);

  async function run(kind: 'apple' | 'google') {
    setBusy(kind);
    try {
      const cred = kind === 'apple' ? await signInWithApple() : await signInWithGoogle();
      if (!cred) return;
      const tokens = await api<AuthTokens>(`/auth/${kind}`, { body: { ...cred, acceptTerms: true }, auth: false });
      await signIn(tokens);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={{ gap: space(3) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: space(2) }}>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
        <Txt variant="caption">{t('auth.or')}</Txt>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
      </View>
      {apple && Platform.OS === 'ios' ? (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
          cornerRadius={14}
          style={{ height: 50 }}
          onPress={() => void run('apple')}
        />
      ) : null}
      <Button title={t('auth.google')} variant="secondary" icon="logo-google" loading={busy === 'google'} onPress={() => void run('google')} />
    </View>
  );
}
