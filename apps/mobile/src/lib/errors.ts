import { Alert } from 'react-native';
import { ApiError } from './api';
import { translate, AppLanguage, StringKey } from '../i18n';
import { STRINGS } from '../i18n/strings';
import { useSettings } from '../stores/settings';

const lang = () => useSettings.getState().appLanguage as AppLanguage;
const has = (key: string): key is StringKey => key in STRINGS.pl;

/**
 * Localized message for one invalid form field. Falls back to the server/zod message (English)
 * when we have no translation for that field, so the reason is never hidden.
 */
export function fieldError(field: string, fallback: string): string {
  const key = `validation.${field.split('.')[0]}`;
  return has(key) ? translate(lang(), key) : fallback;
}

/** Localize a `{ field: message }` map (zod issues or API VALIDATION_ERROR details). */
export function localizeFieldErrors(errors: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(errors).map(([k, v]) => [k, fieldError(k, v)]));
}

/** Human readable, localized message for any API/network error. Never hides the reason. */
export function errorMessage(e: unknown): string {
  const l = lang();
  if (e instanceof ApiError) {
    if (e.code === 'VALIDATION_ERROR' && e.details && typeof e.details === 'object') {
      const msgs = Object.values(localizeFieldErrors(e.details as Record<string, string>));
      if (msgs.length) return [...new Set(msgs)].join('\n');
    }
    const key = `errors.${e.code}`;
    if (has(key)) return translate(l, key);
    return e.message || translate(l, 'common.error');
  }
  return e instanceof Error ? e.message : translate(l, 'common.error');
}

/**
 * Message for a failed TTS/render job. Uses the translated error code when we know it and a
 * generic, actionable fallback otherwise; the raw provider message is appended only for codes we
 * cannot translate (so support can still see it), never instead of a readable sentence.
 */
export function jobErrorMessage(kind: 'tts' | 'render', code?: string | null, raw?: string | null): string {
  const l = lang();
  const key = code ? `errors.${code}` : '';
  if (key && has(key)) return translate(l, key);
  const generic = translate(l, kind === 'tts' ? 'player.failedGeneric' : 'export.failedGeneric');
  return raw ? `${generic} (${code ?? 'ERROR'}: ${raw.slice(0, 160)})` : generic;
}

export function showError(e: unknown, title?: string): void {
  Alert.alert(title ?? translate(lang(), 'common.error'), errorMessage(e));
}

export const isPlanError = (e: unknown) => e instanceof ApiError && (e.code === 'PLAN_REQUIRED' || e.code === 'QUOTA_EXCEEDED' || e.code === 'TEXT_TOO_LONG' || e.code === 'DAILY_LIMIT' || e.code === 'PROJECT_LIMIT');
