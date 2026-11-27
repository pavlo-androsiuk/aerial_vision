import { LanguageCode } from '../constants';

/**
 * Unambiguous abbreviations that TTS models frequently mispronounce or spell out.
 * Expansion only changes what is *spoken* – captions keep the original text.
 *
 * `afterNumber` entries are only expanded when they follow a number ("2024 r." → "2024 roku").
 */
export interface AbbreviationRule {
  abbr: string;
  expansion: string;
  afterNumber?: boolean;
  /** Titles precede a name ("Dr. Smith") and never end a sentence. */
  title?: boolean;
}

export const ABBREVIATIONS: Record<LanguageCode, AbbreviationRule[]> = {
  pl: [
    { abbr: 'np.', expansion: 'na przykład' },
    { abbr: 'itd.', expansion: 'i tak dalej' },
    { abbr: 'itp.', expansion: 'i tym podobne' },
    { abbr: 'tzn.', expansion: 'to znaczy' },
    { abbr: 'tj.', expansion: 'to jest' },
    { abbr: 'tzw.', expansion: 'tak zwany' },
    { abbr: 'ok.', expansion: 'około' },
    { abbr: 'godz.', expansion: 'godzina' },
    { abbr: 'ul.', expansion: 'ulica' },
    { abbr: 'al.', expansion: 'aleja' },
    { abbr: 'prof.', expansion: 'profesor', title: true },
    { abbr: 'dr', expansion: 'doktor', title: true },
    { abbr: 'mgr', expansion: 'magister', title: true },
    { abbr: 'inż.', expansion: 'inżynier', title: true },
    { abbr: 'wg', expansion: 'według' },
    { abbr: 'ww.', expansion: 'wyżej wymieniony' },
    { abbr: 'r.', expansion: 'roku', afterNumber: true },
    { abbr: 'w.', expansion: 'wieku', afterNumber: true },
    { abbr: 'tys.', expansion: 'tysięcy', afterNumber: true },
    { abbr: 'mln', expansion: 'milionów', afterNumber: true },
    { abbr: 'mld', expansion: 'miliardów', afterNumber: true },
  ],
  uk: [
    { abbr: 'напр.', expansion: 'наприклад' },
    { abbr: 'тощо.', expansion: 'тощо' },
    { abbr: 'див.', expansion: 'дивіться' },
    { abbr: 'вул.', expansion: 'вулиця' },
    { abbr: 'просп.', expansion: 'проспект' },
    { abbr: 'проф.', expansion: 'професор', title: true },
    { abbr: 'обл.', expansion: 'область' },
    { abbr: 'р.', expansion: 'року', afterNumber: true },
    { abbr: 'ст.', expansion: 'століття', afterNumber: true },
    { abbr: 'тис.', expansion: 'тисяч', afterNumber: true },
    { abbr: 'млн', expansion: 'мільйонів', afterNumber: true },
    { abbr: 'млрд', expansion: 'мільярдів', afterNumber: true },
    { abbr: 'грн', expansion: 'гривень', afterNumber: true },
  ],
  en: [
    { abbr: 'e.g.', expansion: 'for example' },
    { abbr: 'i.e.', expansion: 'that is' },
    { abbr: 'etc.', expansion: 'et cetera' },
    { abbr: 'vs.', expansion: 'versus' },
    { abbr: 'approx.', expansion: 'approximately' },
    { abbr: 'dr.', expansion: 'Doctor', title: true },
    { abbr: 'mr.', expansion: 'Mister', title: true },
    { abbr: 'mrs.', expansion: 'Missus', title: true },
    { abbr: 'prof.', expansion: 'Professor', title: true },
  ],
};

const cache = new Map<LanguageCode, Map<string, AbbreviationRule>>();

export function abbreviationLookup(language: LanguageCode): Map<string, AbbreviationRule> {
  let m = cache.get(language);
  if (!m) {
    m = new Map(ABBREVIATIONS[language].map((r) => [r.abbr.toLowerCase(), r]));
    cache.set(language, m);
  }
  return m;
}
