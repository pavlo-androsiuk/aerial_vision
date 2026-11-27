import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AppLanguage } from '../i18n';

interface SettingsState {
  appLanguage: AppLanguage;
  onboardingDone: boolean;
  notificationsEnabled: boolean;
  hydrated: boolean;
  setAppLanguage: (l: AppLanguage) => void;
  completeOnboarding: () => void;
  setNotificationsEnabled: (v: boolean) => void;
}

/** Device-level preferences (not secret) persisted in AsyncStorage. */
export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      appLanguage: 'pl',
      onboardingDone: false,
      notificationsEnabled: true,
      hydrated: false,
      setAppLanguage: (appLanguage) => set({ appLanguage }),
      completeOnboarding: () => set({ onboardingDone: true }),
      setNotificationsEnabled: (notificationsEnabled) => set({ notificationsEnabled }),
    }),
    {
      name: 'vox.settings',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ hydrated: _h, ...rest }) => rest,
      onRehydrateStorage: () => () => useSettings.setState({ hydrated: true }),
    },
  ),
);
