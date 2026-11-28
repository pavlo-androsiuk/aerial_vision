import { useState } from 'react';
import { useRouter } from 'expo-router';
import { emailSchema } from '@vox/shared';
import { Banner, Button, Header, Screen, TextField, Txt } from '../../components/ui';
import { api } from '../../lib/api';
import { errorMessage, fieldError } from '../../lib/errors';
import { useT } from '../../i18n';
import { colors, space } from '../../theme';

/** Step 1 of the reset: request a 6-digit code (the e-mail also has a link that works in any browser). */
export default function ForgotPassword() {
  const t = useT();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const goToCode = (addr: string) => router.push({ pathname: '/(auth)/reset-password', params: addr ? { email: addr } : {} });

  async function submit() {
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setError(fieldError('email', parsed.error.issues[0]!.message));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/auth/forgot-password', { body: { email: parsed.data }, auth: false });
      goToCode(parsed.data);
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
      <TextField label={t('auth.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" autoCapitalize="none" />
      {error ? <Banner tone="danger" text={error} /> : null}
      <Button title={t('auth.sendLink')} onPress={submit} loading={busy} disabled={!email.trim()} />
      <Button title={t('auth.haveCode')} variant="ghost" onPress={() => goToCode(email.trim())} style={{ marginTop: space(3) }} />
    </Screen>
  );
}
