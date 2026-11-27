import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Public client configuration (EXPO_PUBLIC_* variables are inlined at build time).
 * NOTHING here is secret: TTS provider keys live only on the server. RevenueCat "public SDK keys"
 * and OAuth client IDs are designed to be shipped in apps.
 */
const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;

function devApiUrl(): string {
  // Android emulator reaches the host machine through 10.0.2.2
  if (Platform.OS === 'android') return 'http://10.0.2.2:3000';
  return 'http://localhost:3000';
}

export const config = {
  apiUrl: (process.env.EXPO_PUBLIC_API_URL ?? extra.apiUrl ?? devApiUrl()).replace(/\/$/, ''),
  adminWebUrl: process.env.EXPO_PUBLIC_ADMIN_URL ?? extra.adminUrl ?? 'https://admin.voxstudio.ai',
  termsUrl: process.env.EXPO_PUBLIC_TERMS_URL ?? 'https://voxstudio.ai/terms',
  privacyUrl: process.env.EXPO_PUBLIC_PRIVACY_URL ?? 'https://voxstudio.ai/privacy',
  revenueCatIosKey: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '',
  revenueCatAndroidKey: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '',
  googleWebClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '',
  googleIosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '',
  easProjectId: (Constants.easConfig?.projectId ?? (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId) as
    | string
    | undefined,
  version: Constants.expoConfig?.version ?? '0.1.0',
};
