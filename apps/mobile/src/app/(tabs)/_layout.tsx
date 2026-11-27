import { useEffect } from 'react';
import { Platform } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useT } from '../../i18n';
import { useMe } from '../../lib/queries';
import { initPurchases, registerForPush } from '../../lib/native';
import { useSettings } from '../../stores/settings';
import { colors, fonts } from '../../theme';

export default function TabsLayout() {
  const t = useT();
  const me = useMe();
  const router = useRouter();
  const qc = useQueryClient();
  const notificationsEnabled = useSettings((s) => s.notificationsEnabled);
  const setAppLanguage = useSettings((s) => s.setAppLanguage);

  // Session-level side effects: push registration, purchases identity, server-side language.
  useEffect(() => {
    if (!me.data) return;
    if (notificationsEnabled) void registerForPush().catch(() => undefined);
    void initPurchases(me.data.id).catch(() => undefined);
  }, [me.data?.id, notificationsEnabled]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (me.data?.appLanguage) setAppLanguage(me.data.appLanguage);
  }, [me.data?.appLanguage, setAppLanguage]);

  // Tapping a "ready" notification opens the result.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const data = r.notification.request.content.data as { type?: string; jobId?: string; renderId?: string };
      void qc.invalidateQueries();
      if (data.type === 'tts' && data.jobId) router.push(`/player/${data.jobId}`);
      if (data.type === 'render' && data.renderId) router.push(`/export/${data.renderId}`);
    });
    return () => sub.remove();
  }, [qc, router]);

  const icon = (name: keyof typeof Ionicons.glyphMap, active: keyof typeof Ionicons.glyphMap) =>
    function TabIcon({ color, focused, size }: { color: unknown; focused: boolean; size: number }) {
      return <Ionicons name={focused ? active : name} size={size - 2} color={color as string} />;
    };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.violetBright,
        tabBarInactiveTintColor: colors.faint,
        tabBarStyle: { backgroundColor: '#0C0C11', borderTopColor: colors.lineSoft, height: Platform.OS === 'ios' ? 88 : 66, paddingTop: 6 },
        tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 11, marginBottom: Platform.OS === 'ios' ? 0 : 8 },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tabs.home'), tabBarIcon: icon('home-outline', 'home') }} />
      <Tabs.Screen name="create" options={{ title: t('tabs.create'), tabBarIcon: icon('mic-outline', 'mic') }} />
      <Tabs.Screen name="studio" options={{ title: t('tabs.studio'), tabBarIcon: icon('film-outline', 'film') }} />
      <Tabs.Screen name="projects" options={{ title: t('tabs.projects'), tabBarIcon: icon('albums-outline', 'albums') }} />
      <Tabs.Screen name="profile" options={{ title: t('tabs.profile'), tabBarIcon: icon('person-circle-outline', 'person-circle') }} />
    </Tabs>
  );
}
