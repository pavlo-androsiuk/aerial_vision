import { Alert } from 'react-native';
import { ApiError } from './api';
import { translate, AppLanguage, StringKey } from '../i18n';
import { useSettings } from '../stores/settings';

/** Human readable, localized message for any API/network error. Never hides the reason. */
export function errorMessage(e: unknown): string {
  const lang = useSettings.getState().appLanguage as AppLanguage;
  if (e instanceof ApiError) {
    const key = `errors.${e.code}` as StringKey;
    const t = translate(lang, key);
    if (t !== key) return t;
    if (e.code === 'VALIDATION_ERROR' && e.details && typeof e.details === 'object') {
      return Object.values(e.details as Record<string, string>).join('\n') || e.message;
    }
    return e.message || translate(lang, 'common.error');
  }
  return e instanceof Error ? e.message : translate(lang, 'common.error');
}

export function showError(e: unknown, title?: string): void {
  const lang = useSettings.getState().appLanguage as AppLanguage;
  Alert.alert(title ?? translate(lang, 'common.error'), errorMessage(e));
}

export const isPlanError = (e: unknown) => e instanceof ApiError && (e.code === 'PLAN_REQUIRED' || e.code === 'QUOTA_EXCEEDED' || e.code === 'TEXT_TOO_LONG' || e.code === 'DAILY_LIMIT' || e.code === 'PROJECT_LIMIT');
