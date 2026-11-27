import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import * as Sharing from 'expo-sharing';
import * as Crypto from 'expo-crypto';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Directory, File, Paths } from 'expo-file-system';
import { Asset as MediaAsset, requestPermissionsAsync as requestMediaPermissions } from 'expo-media-library';
import { api } from './api';
import { config } from './config';

// ------------------------------------------------------------------ notifications

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Registers this device for "your audio/video is ready" pushes. Safe to call repeatedly. */
export async function registerForPush(): Promise<string | null> {
  if (Platform.OS === 'web' || !Device.isDevice) return null;
  if (Platform.OS === 'android') {
    // Android 13+ only shows the permission prompt after a channel exists.
    await Notifications.setNotificationChannelAsync('default', { name: 'VOX STUDIO', importance: Notifications.AndroidImportance.HIGH });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return null;
  if (!config.easProjectId) return null;
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId: config.easProjectId });
  await api('/devices', { body: { pushToken: data, platform: Platform.OS } });
  return data;
}

export async function unregisterPush(token: string | null): Promise<void> {
  if (token) await api(`/devices/${encodeURIComponent(token)}`, { method: 'DELETE' }).catch(() => undefined);
}

// ------------------------------------------------------------------ files

const downloads = () => {
  const dir = new Directory(Paths.cache, 'vox-downloads');
  if (!dir.exists) dir.create();
  return dir;
};

/** Downloads a signed URL into the app cache (re-used if already there). */
export async function downloadToCache(url: string, fileName: string): Promise<File> {
  const target = new File(downloads(), fileName);
  if (target.exists && target.size > 0) return target;
  const uri = await File.downloadFileAsync(url, target);
  return typeof uri === 'string' ? new File(uri) : (uri as unknown as File);
}

export async function shareRemoteFile(url: string, fileName: string, mimeType: string): Promise<void> {
  if (Platform.OS === 'web') {
    globalThis.open?.(url, '_blank');
    return;
  }
  const file = await downloadToCache(url, fileName);
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: fileName });
}

export async function saveVideoToGallery(url: string, fileName: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    globalThis.open?.(url, '_blank');
    return true;
  }
  const perm = await requestMediaPermissions(true, ['video']);
  if (!perm.granted) return false;
  const file = await downloadToCache(url, fileName);
  await MediaAsset.create(file.uri);
  return true;
}

/** Size of cached downloads in bytes and a way to clear them (Settings → storage). */
export function cacheInfo(): { bytes: number; files: number } {
  try {
    const dir = downloads();
    const items = dir.list();
    let bytes = 0;
    for (const i of items) if (i instanceof File) bytes += i.size ?? 0;
    return { bytes, files: items.length };
  } catch {
    return { bytes: 0, files: 0 };
  }
}

export function clearCache(): void {
  try {
    const dir = new Directory(Paths.cache, 'vox-downloads');
    if (dir.exists) dir.delete();
  } catch {
    /* nothing cached */
  }
}

// ------------------------------------------------------------------ social sign-in

export async function appleSignInAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  return AppleAuthentication.isAvailableAsync().catch(() => false);
}

/** Returns the Apple identity token + the raw nonce the server verifies against the token. */
export async function signInWithApple(): Promise<{ idToken: string; nonce: string; displayName?: string } | null> {
  const rawNonce = Crypto.randomUUID();
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  try {
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
    if (!cred.identityToken) return null;
    const name = [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(' ');
    return { idToken: cred.identityToken, nonce: rawNonce, displayName: name || undefined };
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null;
    throw e;
  }
}

/** Google Sign-In through the native SDK (requires a development/store build, not Expo Go). */
export async function signInWithGoogle(): Promise<{ idToken: string } | null> {
  if (Platform.OS === 'web') throw new Error('Google Sign-In is available in the mobile app');
  if (!config.googleWebClientId) throw new Error('Google Sign-In is not configured (EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID)');
  const mod = await import('@react-native-google-signin/google-signin');
  mod.GoogleSignin.configure({ webClientId: config.googleWebClientId, iosClientId: config.googleIosClientId || undefined });
  if (Platform.OS === 'android') await mod.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const res = await mod.GoogleSignin.signIn();
  if (!mod.isSuccessResponse(res)) return null;
  const idToken = res.data.idToken;
  if (!idToken) throw new Error('Google did not return an ID token');
  return { idToken };
}

// ------------------------------------------------------------------ purchases (RevenueCat)

export interface StorePackage {
  identifier: string;
  productId: string;
  priceString: string;
  title: string;
  raw: unknown;
}

async function purchasesModule() {
  if (Platform.OS === 'web') return null;
  const apiKey = Platform.OS === 'ios' ? config.revenueCatIosKey : config.revenueCatAndroidKey;
  if (!apiKey) return null;
  try {
    const mod = (await import('react-native-purchases')).default;
    return { mod, apiKey };
  } catch {
    return null; // native module missing (e.g. Expo Go)
  }
}

let configuredFor: string | null = null;

/** Configures RevenueCat with our user id as appUserID so webhooks map purchases to accounts. */
export async function initPurchases(userId: string): Promise<boolean> {
  const m = await purchasesModule();
  if (!m) return false;
  if (configuredFor !== userId) {
    if (configuredFor === null) m.mod.configure({ apiKey: m.apiKey, appUserID: userId });
    else await m.mod.logIn(userId);
    configuredFor = userId;
  }
  return true;
}

export async function getStorePackages(userId: string): Promise<StorePackage[] | null> {
  if (!(await initPurchases(userId))) return null;
  const m = (await purchasesModule())!;
  const offerings = await m.mod.getOfferings();
  return (offerings.current?.availablePackages ?? []).map((p) => ({
    identifier: p.identifier,
    productId: p.product.identifier,
    priceString: p.product.priceString,
    title: p.product.title,
    raw: p,
  }));
}

/** Buys a package, then asks our server to verify entitlements with RevenueCat. */
export async function purchase(pkg: StorePackage): Promise<void> {
  const m = await purchasesModule();
  if (!m) throw new Error('Purchases are not available in this build');
  await m.mod.purchasePackage(pkg.raw as never);
  await api('/billing/sync', { method: 'POST' });
}

export async function restorePurchases(userId: string): Promise<void> {
  if (!(await initPurchases(userId))) throw new Error('Purchases are not available in this build');
  const m = (await purchasesModule())!;
  await m.mod.restorePurchases();
  await api('/billing/sync', { method: 'POST' });
}
