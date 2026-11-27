import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { LanguageCode, PronunciationEntry, VoiceSettings } from '@vox/shared';

export interface EditorDraft {
  projectId: string | null;
  title: string;
  text: string;
  language: LanguageCode;
  /** Locale filter for English (US/GB accents). */
  locale: string | null;
  voiceId: string | null;
  settings: VoiceSettings;
  dictionary: PronunciationEntry[];
  updatedAt: number;
}

interface EditorState extends EditorDraft {
  hydrated: boolean;
  setText: (text: string) => void;
  setLanguage: (language: LanguageCode, locale?: string | null) => void;
  setVoice: (voiceId: string | null, defaults?: Partial<VoiceSettings>) => void;
  setSettings: (s: Partial<VoiceSettings>) => void;
  setDictionary: (d: PronunciationEntry[]) => void;
  setProject: (projectId: string | null, title?: string) => void;
  loadFromProject: (p: { id: string; title: string; text: string; language: string; voiceId: string | null; settings: unknown; dictionary: unknown }) => void;
  reset: () => void;
}

const DEFAULT_SETTINGS: VoiceSettings = { speed: 1, pitch: 0, stability: 0.5, similarity: 0.75, style: 0 };
const empty = (): EditorDraft => ({
  projectId: null,
  title: '',
  text: '',
  language: 'pl',
  locale: null,
  voiceId: null,
  settings: DEFAULT_SETTINGS,
  dictionary: [],
  updatedAt: 0,
});

/**
 * The text editor draft is persisted locally on every change, so an unfinished project survives
 * an app crash, a closed app or a lost connection ("recover unfinished projects").
 */
export const useEditor = create<EditorState>()(
  persist(
    (set) => ({
      ...empty(),
      hydrated: false,
      setText: (text) => set({ text, updatedAt: Date.now() }),
      setLanguage: (language, locale = null) => set((s) => ({ language, locale, voiceId: s.language === language ? s.voiceId : null, updatedAt: Date.now() })),
      setVoice: (voiceId, defaults) => set((s) => ({ voiceId, settings: defaults ? { ...s.settings, ...defaults } : s.settings, updatedAt: Date.now() })),
      setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p }, updatedAt: Date.now() })),
      setDictionary: (dictionary) => set({ dictionary, updatedAt: Date.now() }),
      setProject: (projectId, title) => set((s) => ({ projectId, title: title ?? s.title })),
      loadFromProject: (p) =>
        set({
          projectId: p.id,
          title: p.title,
          text: p.text,
          language: (['pl', 'uk', 'en'].includes(p.language) ? p.language : 'pl') as LanguageCode,
          voiceId: p.voiceId,
          settings: { ...DEFAULT_SETTINGS, ...((p.settings as Partial<VoiceSettings>) ?? {}) },
          dictionary: Array.isArray(p.dictionary) ? (p.dictionary as PronunciationEntry[]) : [],
          locale: null,
          updatedAt: Date.now(),
        }),
      reset: () => set({ ...empty() }),
    }),
    {
      name: 'vox.editor-draft',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ hydrated: _h, ...rest }) => rest,
      onRehydrateStorage: () => () => useEditor.setState({ hydrated: true }),
    },
  ),
);
