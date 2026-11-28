// Fails when a UI string key exists in one language but not in the others.
import { readFileSync } from 'node:fs';
const ts = readFileSync(new URL('../src/i18n/strings.ts', import.meta.url), 'utf8');
const section = (start, end) => {
  const a = ts.indexOf(start);
  const b = ts.indexOf(end, a + start.length);
  return new Set([...ts.slice(a, b).matchAll(/^\s+'([a-zA-Z0-9_.-]+)':/gm)].map((m) => m[1]));
};
const langs = {
  pl: section('  pl: {', '  uk: {} as'),
  uk: section('STRINGS.uk = {', 'STRINGS.en = {'),
  en: section('STRINGS.en = {', 'export type StringKey'),
};
let failed = false;
for (const [a, ka] of Object.entries(langs)) {
  for (const [b, kb] of Object.entries(langs)) {
    if (a === b) continue;
    const missing = [...ka].filter((k) => !kb.has(k));
    if (missing.length) {
      failed = true;
      console.error(`Missing in ${b} (present in ${a}): ${missing.join(', ')}`);
    }
  }
}
if (failed) process.exit(1);
console.log(`i18n OK – ${langs.pl.size} keys in pl, uk, en`);
