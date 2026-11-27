import { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Banner, Button, Header, Screen, TextField, Txt } from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { keys } from '../lib/queries';
import { useAuth } from '../stores/auth';
import { useT } from '../i18n';
import { colors, space } from '../theme';

/** E-mail confirmation – deep link target (…/verify-email?token=…) with manual code fallback. */
export default function VerifyEmail() {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const signedIn = useAuth((s) => s.status === 'signedIn');
  const params = useLocalSearchParams<{ token?: string }>();
  const [token, setToken] = useState(params.token ?? '');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function verify(tk = token) {
    setState('busy');
    setError(null);
    try {
      await api('/auth/verify-email', { body: { token: tk.trim() }, auth: false });
      setState('done');
      void qc.invalidateQueries({ queryKey: keys.me });
    } catch (e) {
      setError(errorMessage(e));
      setState('idle');
    }
  }

  useEffect(() => {
    if (params.token) void verify(params.token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.token]);

  async function resend() {
    try {
      await api('/auth/resend-verification', { method: 'POST' });
      setState('sent');
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <Screen>
      <Header title={t('auth.verifyTitle')} />
      {state === 'done' ? (
        <>
          <Banner tone="success" text={t('auth.verifyDone')} />
          <Button title={t('common.continue')} onPress={() => router.replace(signedIn ? '/(tabs)' : '/(auth)/sign-in')} style={{ marginTop: space(4) }} />
        </>
      ) : (
        <>
          <Txt color={colors.muted} style={{ marginBottom: space(5) }}>{t('auth.verifyBody')}</Txt>
          <TextField label={t('auth.code')} value={token} onChangeText={setToken} autoCorrect={false} />
          {error ? <Txt color={colors.danger}>{error}</Txt> : null}
          {state === 'sent' ? <Banner tone="success" text={t('auth.resetSent')} /> : null}
          <Button title={t('common.continue')} onPress={() => void verify()} loading={state === 'busy'} disabled={!token} />
          {signedIn ? <Button title={t('auth.verifyResend')} variant="ghost" onPress={resend} style={{ marginTop: space(2) }} /> : null}
        </>
      )}
    </Screen>
  );
}
