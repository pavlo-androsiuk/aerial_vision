import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Banner, Button, Header, Screen, TextField, Txt } from '../../components/ui';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useT } from '../../i18n';
import { colors, space } from '../../theme';

export default function ForgotPassword() {
  const t = useT();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api('/auth/forgot-password', { body: { email: email.trim() }, auth: false });
      setSent(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Header title={t('auth.resetTitle')} />
      <Txt color={colors.muted} style={{ marginBottom: space(5) }}>{t('auth.resetBody')}</Txt>
      <TextField label={t('auth.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" />
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      {sent ? <Banner tone="success" text={t('auth.resetSent')} /> : null}
      <Button title={t('auth.sendLink')} onPress={submit} loading={busy} disabled={!email} />
      {sent ? <Button title={t('auth.code')} variant="ghost" onPress={() => router.push('/(auth)/reset-password')} style={{ marginTop: space(3) }} /> : null}
    </Screen>
  );
}
