import { TextField } from './ui';
import { useT } from '../i18n';

/** 6-digit one-time code input (SMS/e-mail autofill on iOS & Android, digits only). */
export function CodeField({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  const t = useT();
  return (
    <TextField
      label={t('auth.codeLabel')}
      value={value}
      onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))}
      keyboardType="number-pad"
      inputMode="numeric"
      autoComplete="one-time-code"
      textContentType="oneTimeCode"
      maxLength={6}
      placeholder="123456"
      autoCorrect={false}
      error={error}
      style={{ letterSpacing: 6, fontSize: 22 }}
    />
  );
}
