import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Expo app configuration. Values that differ per environment come from EAS / .env
 * (EXPO_PUBLIC_* are public by design – never put secrets here).
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'VOX STUDIO AI',
  slug: 'vox-studio-ai',
  scheme: 'voxstudio',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'dark',
  backgroundColor: '#07070A',
  ios: {
    bundleIdentifier: process.env.IOS_BUNDLE_ID ?? 'ai.voxstudio.app',
    buildNumber: '1',
    supportsTablet: true,
    usesAppleSignIn: true,
    associatedDomains: ['applinks:app.voxstudio.ai'],
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSPhotoLibraryUsageDescription: 'VOX STUDIO AI uses your photos and videos as video backgrounds and logos.',
      NSPhotoLibraryAddUsageDescription: 'VOX STUDIO AI saves exported videos to your photo library.',
    },
    privacyManifests: {
      NSPrivacyAccessedAPITypes: [
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] },
      ],
    },
  },
  android: {
    package: process.env.ANDROID_PACKAGE ?? 'ai.voxstudio.app',
    versionCode: 1,
    adaptiveIcon: {
      backgroundColor: '#07070A',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    blockedPermissions: ['android.permission.RECORD_AUDIO'],
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          { scheme: 'https', host: 'app.voxstudio.ai', pathPrefix: '/verify-email' },
          { scheme: 'https', host: 'app.voxstudio.ai', pathPrefix: '/reset-password' },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  web: { favicon: './assets/favicon.png', output: 'single', bundler: 'metro' },
  plugins: [
    'expo-router',
    'expo-font',
    'expo-localization',
    'expo-secure-store',
    'expo-apple-authentication',
    ['expo-splash-screen', { image: './assets/splash-icon.png', imageWidth: 160, backgroundColor: '#07070A' }],
    ['expo-audio', { enableBackgroundPlayback: false }],
    'expo-video',
    ['expo-notifications', { color: '#8B5CF6' }],
    ['expo-image-picker', { photosPermission: 'VOX STUDIO AI uses your photos and videos as video backgrounds and logos.', cameraPermission: false, microphonePermission: false }],
    ['expo-media-library', { photosPermission: 'VOX STUDIO AI uses your photos and videos as video backgrounds.', savePhotosPermission: 'VOX STUDIO AI saves exported videos to your gallery.', granularPermissions: ['photo', 'video'] }],
    ['@react-native-google-signin/google-signin', { iosUrlScheme: process.env.GOOGLE_IOS_URL_SCHEME ?? 'com.googleusercontent.apps.replace-me' }],
  ],
  experiments: { typedRoutes: false },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL,
    adminUrl: process.env.EXPO_PUBLIC_ADMIN_URL,
    eas: { projectId: process.env.EAS_PROJECT_ID },
  },
});
