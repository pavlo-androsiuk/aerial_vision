import { getLocales } from 'expo-localization';
import { STRINGS, StringKey } from './strings';
import { useSettings } from '../stores/settings';

export type AppLanguage = 'pl' | 'uk' | 'en';

export function deviceLanguage(): AppLanguage {
  try {
    const code = getLocales()[0]?.languageCode;
    return code === 'uk' || code === 'en' ? code : code === 'pl' ? 'pl' : 'en';
  } catch {
    return 'pl';
  }
}

export function translate(lang: AppLanguage, key: StringKey, vars?: Record<string, string | number>): string {
  let s = STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? STRINGS.pl[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

/** Translation hook bound to the user's app language. */
export function useT() {
  const lang = useSettings((s) => s.appLanguage);
  return (key: StringKey, vars?: Record<string, string | number>) => translate(lang, key, vars);
}

export type { StringKey };
