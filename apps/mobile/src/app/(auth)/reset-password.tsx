import { useState } from 'react';
import { Alert } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { passwordSchema } from '@vox/shared';
import { Button, Header, Screen, TextField, Txt } from '../../components/ui';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useT } from '../../i18n';
import { colors } from '../../theme';

/** Opened from the e-mail link (…/reset-password?token=…) or by pasting the code manually. */
export default function ResetPassword() {
  const t = useT();
  const router = useRouter();
  const params = useLocalSearchParams<{ token?: string }>();
  const [token, setToken] = useState(params.token ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const p = passwordSchema.safeParse(password);
    if (!p.success) {
      setError(p.error.issues[0]!.message);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/auth/reset-password', { body: { token: token.trim(), password }, auth: false });
      Alert.alert(t('common.done'), t('auth.passwordChanged'));
      router.replace('/(auth)/sign-in');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('auth.resetTitle')} />
      {!params.token ? <TextField label={t('auth.code')} value={token} onChangeText={setToken} autoCorrect={false} /> : null}
      <TextField label={t('auth.newPassword')} value={password} onChangeText={setPassword} secure autoComplete="new-password" hint={t('auth.passwordHint')} />
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      <Button title={t('auth.setPassword')} onPress={submit} loading={busy} disabled={!token || !password} />
    </Screen>
  );
}
