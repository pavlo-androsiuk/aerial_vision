import { useState } from 'react';
import { Alert } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { emailSchema, otpCodeSchema, passwordSchema } from '@vox/shared';
import { Banner, Button, Header, Screen, TextField, Txt } from '../../components/ui';
import { CodeField } from '../../components/CodeField';
import { api } from '../../lib/api';
import { errorMessage, fieldError } from '../../lib/errors';
import { useT } from '../../i18n';
import { colors, space } from '../../theme';

/**
 * Step 2 of the reset. Two ways in:
 *  - deep link from the e-mail (voxstudio://reset-password?token=…) → only the new password is needed;
 *  - manual: e-mail + 6-digit code from the message + new password.
 */
export default function ResetPassword() {
  const t = useT();
  const router = useRouter();
  const params = useLocalSearchParams<{ token?: string; email?: string }>();
  const linkMode = !!params.token;
  const [email, setEmail] = useState(params.email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function validate() {
    const out: Record<string, string> = {};
    if (!linkMode) {
      const e = emailSchema.safeParse(email);
      if (!e.success) out.email = fieldError('email', e.error.issues[0]!.message);
      const c = otpCodeSchema.safeParse(code);
      if (!c.success) out.code = fieldError('code', c.error.issues[0]!.message);
    }
    const p = passwordSchema.safeParse(password);
    if (!p.success) out.password = fieldError('password', p.error.issues[0]!.message);
    setErrors(out);
    return Object.keys(out).length === 0;
  }

  async function submit() {
    setError(null);
    if (!validate()) return;
    setBusy(true);
    try {
      const body = linkMode ? { token: params.token, password } : { email: email.trim(), code, password };
      await api('/auth/reset-password', { body, auth: false });
      Alert.alert(t('common.done'), t('auth.passwordChanged'));
      router.replace('/(auth)/sign-in');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError(null);
    try {
      await api('/auth/forgot-password', { body: { email: email.trim() }, auth: false });
      Alert.alert(t('common.done'), t('auth.resetSent'));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <Screen>
      <Header title={t('auth.resetTitle')} />
      {linkMode ? null : (
        <>
          <Txt color={colors.muted} style={{ marginBottom: space(4) }}>
            {params.email ? t('auth.codeSentTo', { email: params.email }) : t('auth.enterCode')}
          </Txt>
          {params.email ? null : (
            <TextField label={t('auth.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" autoCapitalize="none" error={errors.email} />
          )}
          <CodeField value={code} onChange={setCode} error={errors.code} />
        </>
      )}
      <TextField
        label={t('auth.newPassword')}
        value={password}
        onChangeText={setPassword}
        secure
        autoComplete="new-password"
        textContentType="newPassword"
        hint={t('auth.passwordHint')}
        error={errors.password}
      />
      {error ? <Banner tone="danger" text={error} /> : null}
      <Button title={t('auth.setPassword')} onPress={submit} loading={busy} disabled={!password || (!linkMode && (code.length !== 6 || !email.trim()))} />
      {!linkMode && email.trim() ? <Button title={t('auth.verifyResend')} variant="ghost" onPress={resend} style={{ marginTop: space(2) }} /> : null}
    </Screen>
  );
}
