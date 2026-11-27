import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import NetInfo from '@react-native-community/netinfo';
import { Ionicons } from '@expo/vector-icons';
import { useT } from '../i18n';
import { colors, fonts } from '../theme';

/** Global "you are offline" strip – edits keep working locally and sync when back online. */
export function OfflineBanner() {
  const [offline, setOffline] = useState(false);
  const insets = useSafeAreaInsets();
  const t = useT();
  useEffect(() => NetInfo.addEventListener((s) => setOffline(s.isConnected === false)), []);
  if (!offline) return null;
  return (
    <View
      accessibilityRole="alert"
      style={{ position: 'absolute', top: insets.top + 4, left: 16, right: 16, zIndex: 100, flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: '#3A2A0A', borderColor: '#7A5A14', borderWidth: 1, borderRadius: 12, padding: 10 }}
    >
      <Ionicons name="cloud-offline-outline" size={18} color={colors.warning} />
      <Text style={{ color: '#FDE68A', fontFamily: fonts.medium, fontSize: 13, flex: 1 }}>{t('common.offline')}</Text>
    </View>
  );
}
