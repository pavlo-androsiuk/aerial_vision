import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { formatNumber } from '@vox/shared';
import { Badge, Button, Card, ListItem, Loading, ProgressBar, Screen, Section, Segmented, TextField, Txt } from '../../components/ui';
import { api, uploadFile } from '../../lib/api';
import { keys, useMe } from '../../lib/queries';
import { showError } from '../../lib/errors';
import type { Me } from '../../lib/types';
import { useAuth } from '../../stores/auth';
import { useSettings } from '../../stores/settings';
import { AppLanguage, useT } from '../../i18n';
import { colors, space } from '../../theme';

export default function Profile() {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  const signOut = useAuth((s) => s.signOut);
  const setAppLanguage = useSettings((s) => s.setAppLanguage);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ displayName: '', username: '' });
  const [uploading, setUploading] = useState(false);

  if (!me.data) return <Screen>{me.isLoading ? <Loading /> : <Button title={t('common.retry')} onPress={() => void me.refetch()} />}</Screen>;
  const u = me.data;

  async function save(body: Record<string, unknown>) {
    try {
      const next = await api<Me>('/me', { method: 'PATCH', body });
      qc.setQueryData(keys.me, next);
      setEditing(false);
    } catch (e) {
      showError(e);
    }
  }

  async function changePhoto() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', allowsEditing: true, aspect: [1, 1], quality: 0.85 });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    setUploading(true);
    try {
      const next = await uploadFile<Me>('/me/avatar', { uri: a.uri, name: a.fileName ?? 'avatar.jpg', type: a.mimeType ?? 'image/jpeg' });
      qc.setQueryData(keys.me, next);
    } catch (e) {
      showError(e);
    } finally {
      setUploading(false);
    }
  }

  const usage = u.usage;
  return (
    <Screen>
      <Txt variant="title" style={{ marginTop: space(3) }}>{t('profile.title')}</Txt>
      <Card style={{ marginTop: space(4), flexDirection: 'row', gap: space(4), alignItems: 'center' }}>
        <Pressable onPress={changePhoto} accessibilityRole="button" accessibilityLabel={t('profile.changePhoto')}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.surface3, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
            {u.avatarUrl ? <Image source={{ uri: u.avatarUrl }} style={{ width: 72, height: 72 }} /> : <Ionicons name="person" size={32} color={colors.muted} />}
          </View>
          <View style={{ position: 'absolute', right: -2, bottom: -2, backgroundColor: colors.violet, borderRadius: 12, padding: 5 }}>
            <Ionicons name={uploading ? 'hourglass' : 'camera'} size={12} color="#fff" />
          </View>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Txt variant="heading">{u.displayName ?? u.email}</Txt>
          {u.username ? <Txt variant="label">@{u.username}</Txt> : null}
          <Txt variant="caption">{u.email}</Txt>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
            <Badge label={u.planCode} tone={u.planCode === 'FREE' ? 'default' : 'violet'} />
            {!u.emailVerified ? <Badge label="!" tone="warning" /> : null}
          </View>
        </View>
        <Pressable
          onPress={() => {
            setForm({ displayName: u.displayName ?? '', username: u.username ?? '' });
            setEditing(!editing);
          }}
          accessibilityRole="button"
        >
          <Ionicons name="create-outline" size={22} color={colors.silver} />
        </Pressable>
      </Card>

      {editing ? (
        <Card style={{ marginTop: space(3) }}>
          <TextField label={t('profile.displayName')} value={form.displayName} onChangeText={(v) => setForm({ ...form, displayName: v })} autoCapitalize="words" />
          <TextField label={t('profile.username')} value={form.username} onChangeText={(v) => setForm({ ...form, username: v })} />
          <Button title={t('common.save')} onPress={() => void save({ displayName: form.displayName || undefined, username: form.username || undefined })} />
        </Card>
      ) : null}

      <Section title={t('profile.usage')}>
        <Card>
          <Txt variant="label">{t('home.credits')}</Txt>
          <Txt variant="heading" style={{ marginVertical: 6 }}>
            {formatNumber(usage.creditsUsed)} / {formatNumber(usage.creditLimit)}
          </Txt>
          <ProgressBar value={usage.creditLimit ? usage.creditsUsed / usage.creditLimit : 0} />
          <Txt variant="label" style={{ marginTop: space(4) }}>{t('profile.videoMinutes')}</Txt>
          <Txt variant="heading" style={{ marginVertical: 6 }}>
            {Math.round(usage.renderSecondsUsed / 60)} / {Math.round(usage.renderSecondsLimit / 60)} min
          </Txt>
          <ProgressBar value={usage.renderSecondsLimit ? usage.renderSecondsUsed / usage.renderSecondsLimit : 0} color={colors.silver} />
          <Txt variant="caption" style={{ marginTop: space(3) }}>→ {new Date(usage.periodEnd).toLocaleDateString()}</Txt>
        </Card>
      </Section>

      <Section title={t('profile.appLanguage')}>
        <Segmented<AppLanguage>
          value={u.appLanguage}
          onChange={(l) => {
            setAppLanguage(l);
            void save({ appLanguage: l });
          }}
          options={[
            { value: 'pl', label: 'Polski' },
            { value: 'uk', label: 'Українська' },
            { value: 'en', label: 'English' },
          ]}
        />
      </Section>

      <Section title={t('profile.settings')}>
        <ListItem icon="diamond-outline" title={t('profile.manage')} subtitle={`${t('profile.plan')}: ${u.planCode}`} onPress={() => router.push('/subscription')} />
        <ListItem icon="time-outline" title={t('projects.history')} onPress={() => router.push('/(tabs)/projects')} />
        <ListItem icon="settings-outline" title={t('settings.title')} onPress={() => router.push('/settings')} />
        {u.role !== 'USER' ? <ListItem icon="shield-checkmark-outline" title={t('profile.admin')} onPress={() => router.push('/admin')} /> : null}
        <ListItem icon="log-out-outline" title={t('profile.signOut')} danger onPress={() => void signOut().then(() => qc.clear())} />
      </Section>
    </Screen>
  );
}
