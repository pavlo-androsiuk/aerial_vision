import { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { emailSchema } from '@vox/shared';
import { Banner, Button, Header, Loading, Screen, TextField, Txt } from '../components/ui';
import { CodeField } from '../components/CodeField';
import { api } from '../lib/api';
import { errorMessage, fieldError } from '../lib/errors';
import { keys, useMe } from '../lib/queries';
import { useAuth } from '../stores/auth';
import { useT } from '../i18n';
import { colors, space } from '../theme';

/**
 * E-mail confirmation. Deep link target (voxstudio://verify-email?token=…) verifies automatically;
 * otherwise the user types the 6-digit code from the message (auto-submits on the 6th digit).
 */
export default function VerifyEmail() {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const signedIn = useAuth((s) => s.status === 'signedIn');
  const me = useMe(signedIn);
  const params = useLocalSearchParams<{ token?: string; email?: string }>();
  const knownEmail = me.data?.email ?? params.email ?? '';
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>(params.token ? 'busy' : 'idle');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastTried = useRef('');
  const address = (knownEmail || email).trim();

  async function verify(body: { token: string } | { email: string; code: string }) {
    setState('busy');
    setError(null);
    setNotice(null);
    try {
      await api('/auth/verify-email', { body, auth: false });
      setState('done');
      void qc.invalidateQueries({ queryKey: keys.me });
    } catch (e) {
      setError(errorMessage(e));
      setState('idle');
    }
  }

  function submitCode() {
    const parsed = emailSchema.safeParse(address);
    if (!parsed.success) {
      setError(fieldError('email', parsed.error.issues[0]!.message));
      return;
    }
    lastTried.current = code;
    void verify({ email: parsed.data, code });
  }

  useEffect(() => {
    if (params.token) void verify({ token: params.token });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.token]);

  // Auto-submit once 6 digits are entered (not again for the same wrong code).
  useEffect(() => {
    if (code.length === 6 && address && state === 'idle' && code !== lastTried.current) submitCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, address]);

  async function resend() {
    setError(null);
    try {
      await api('/auth/resend-verification', { method: 'POST' });
      setNotice(t('auth.codeSentTo', { email: address }));
      setCode('');
      lastTried.current = '';
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const alreadyVerified = signedIn && me.data?.emailVerified;

  return (
    <Screen>
      <Header title={t('auth.verifyTitle')} />
      {state === 'done' || alreadyVerified ? (
        <>
          <Banner tone="success" text={t('auth.verifyDone')} />
          <Button title={t('common.continue')} onPress={() => router.replace(signedIn ? '/(tabs)' : '/(auth)/sign-in')} style={{ marginTop: space(4) }} />
        </>
      ) : params.token && state === 'busy' ? (
        <Loading />
      ) : (
        <>
          <Txt color={colors.muted} style={{ marginBottom: space(2) }}>{t('auth.verifyBody')}</Txt>
          <Txt color={colors.muted} style={{ marginBottom: space(5) }}>
            {knownEmail ? t('auth.codeSentTo', { email: knownEmail }) : t('auth.enterCode')}
          </Txt>
          {knownEmail ? null : (
            <TextField label={t('auth.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" autoCapitalize="none" />
          )}
          <CodeField value={code} onChange={setCode} />
          {error ? <Banner tone="danger" text={error} /> : null}
          {notice ? <Banner tone="success" text={notice} /> : null}
          <Button title={t('auth.verifyCta')} onPress={submitCode} loading={state === 'busy'} disabled={code.length !== 6 || !address} />
          {signedIn ? <Button title={t('auth.verifyResend')} variant="ghost" onPress={resend} style={{ marginTop: space(2) }} /> : null}
        </>
      )}
    </Screen>
  );
}
