import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * Tokens are stored in the iOS Keychain / Android Keystore via expo-secure-store.
 * expo-secure-store is not available on web (used only for development previews), where we
 * fall back to sessionStorage so tokens do not outlive the browser tab.
 */
export const secureStorage = {
  async get(key: string): Promise<string | null> {
    if (Platform.OS === 'web') {
      try {
        return globalThis.sessionStorage?.getItem(key) ?? null;
      } catch {
        return null;
      }
    }
    return SecureStore.getItemAsync(key);
  },
  async set(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') {
      try {
        globalThis.sessionStorage?.setItem(key, value);
      } catch {
        /* storage blocked */
      }
      return;
    }
    await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
  },
  async remove(key: string): Promise<void> {
    if (Platform.OS === 'web') {
      try {
        globalThis.sessionStorage?.removeItem(key);
      } catch {
        /* storage blocked */
      }
      return;
    }
    await SecureStore.deleteItemAsync(key);
  },
};
