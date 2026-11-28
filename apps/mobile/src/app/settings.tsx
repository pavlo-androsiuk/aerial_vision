import { useState } from 'react';
import { Alert, Linking, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { formatBytes } from '@vox/shared';
import { Button, Card, Header, ListItem, Screen, Section, SwitchRow, TextField, Txt } from '../components/ui';
import { api } from '../lib/api';
import { keys, useMe } from '../lib/queries';
import { cacheInfo, clearCache, registerForPush } from '../lib/native';
import { errorMessage, showError } from '../lib/errors';
import { config } from '../lib/config';
import type { Me } from '../lib/types';
import { useAuth } from '../stores/auth';
import { useSettings } from '../stores/settings';
import { useEditor } from '../stores/editor';
import { useT } from '../i18n';
import { colors, space } from '../theme';

export default function Settings() {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  const signOut = useAuth((s) => s.signOut);
  const resetDraft = useEditor((s) => s.reset);
  const { notificationsEnabled, setNotificationsEnabled } = useSettings();
  const [cache, setCache] = useState(cacheInfo());
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [password, setPassword] = useState('');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [error, setError] = useState<string | null>(null);

  async function exportData() {
    try {
      const data = await api<unknown>('/me/export');
      const json = JSON.stringify(data, null, 2);
      if (Platform.OS === 'web') {
        Alert.alert(t('settings.exportTitle'), json.slice(0, 2000));
        return;
      }
      const dir = new Directory(Paths.cache, 'vox-export');
      if (!dir.exists) dir.create();
      const file = new File(dir, `vox-studio-data-${Date.now()}.json`);
      file.create();
      file.write(json);
      await Sharing.shareAsync(file.uri, { mimeType: 'application/json' });
    } catch (e) {
      showError(e);
    }
  }

  async function deleteAccount() {
    setError(null);
    try {
      await api('/me', { method: 'DELETE', body: { confirm, password: password || undefined } });
      resetDraft();
      clearCache();
      await signOut();
      qc.clear();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function changePassword() {
    try {
      const tokens = await api<{ accessToken: string; refreshToken: string; accessTokenExpiresAt: string }>('/auth/change-password', {
        body: { currentPassword: pw.current, newPassword: pw.next },
      });
      await useAuth.getState().signIn(tokens);
      setPw({ current: '', next: '' });
      Alert.alert(t('common.done'), t('common.saved'));
    } catch (e) {
      showError(e);
    }
  }

  return (
    <Screen>
      <Header title={t('settings.title')} />
      <SwitchRow
        label={t('settings.notifications')}
        value={notificationsEnabled}
        onChange={(v) => {
          setNotificationsEnabled(v);
          if (v) void registerForPush().catch(() => undefined);
        }}
      />
      <SwitchRow
        label={t('settings.marketing')}
        value={!!me.data?.marketingConsent}
        onChange={(v) => void api<Me>('/me', { method: 'PATCH', body: { marketingConsent: v } }).then((m) => qc.setQueryData(keys.me, m)).catch(showError)}
      />

      <Section title={t('settings.storage')}>
        <ListItem
          icon="trash-bin-outline"
          title={t('settings.clearCache')}
          subtitle={`${formatBytes(cache.bytes)} · ${cache.files}`}
          onPress={() => {
            clearCache();
            setCache(cacheInfo());
          }}
        />
      </Section>

      {me.data?.hasPassword ? (
        <Section title={t('settings.changePassword')}>
          <TextField label={t('auth.password')} value={pw.current} onChangeText={(v) => setPw({ ...pw, current: v })} secure />
          <TextField label={t('auth.newPassword')} value={pw.next} onChangeText={(v) => setPw({ ...pw, next: v })} secure hint={t('auth.passwordHint')} />
          <Button title={t('common.save')} variant="secondary" small disabled={!pw.current || !pw.next} onPress={changePassword} />
        </Section>
      ) : null}

      <Section title={t('settings.privacy')}>
        <ListItem icon="download-outline" title={t('settings.exportData')} onPress={exportData} />
        <ListItem icon="person-remove-outline" title={t('settings.deleteAccount')} danger onPress={() => setDeleting(!deleting)} />
        {deleting ? (
          <Card style={{ marginTop: space(3), borderColor: '#5B2323' }}>
            <Txt color={colors.silver} style={{ marginBottom: space(3) }}>{t('settings.deleteConfirm')}</Txt>
            <TextField value={confirm} onChangeText={setConfirm} placeholder="DELETE" autoCapitalize="characters" />
            {me.data?.hasPassword ? <TextField label={t('auth.password')} value={password} onChangeText={setPassword} secure /> : null}
            {error ? <Txt color={colors.danger}>{error}</Txt> : null}
            <Button title={t('settings.deleteAccount')} variant="danger" disabled={confirm !== 'DELETE'} onPress={deleteAccount} />
          </Card>
        ) : null}
      </Section>

      <Section title={t('settings.legal')}>
        <ListItem icon="document-text-outline" title={t('settings.terms')} onPress={() => void Linking.openURL(config.termsUrl)} />
        <ListItem icon="shield-outline" title={t('settings.privacyPolicy')} onPress={() => void Linking.openURL(config.privacyUrl)} />
        <ListItem icon="diamond-outline" title={t('profile.manage')} onPress={() => router.push('/subscription')} />
      </Section>
      <Txt variant="caption" style={{ marginTop: space(6), textAlign: 'center' }}>
        {t('settings.version')} {config.version} · API {config.apiUrl.replace(/^https?:\/\//, '')}
      </Txt>
    </Screen>
  );
}
