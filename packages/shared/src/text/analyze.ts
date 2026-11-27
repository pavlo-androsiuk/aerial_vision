import { CHARS_PER_SECOND, LanguageCode } from '../constants';
import { detectLanguage, findMixedLanguageSegments, LanguageDetection, MixedLanguageSegment } from './detect-language';
import { buildSpeechScript, PronunciationEntry } from './speech-script';

export type TextWarningCode =
  | 'EMPTY'
  | 'TOO_LONG'
  | 'LANGUAGE_MISMATCH'
  | 'MIXED_LANGUAGES'
  | 'UNSUPPORTED_LANGUAGE'
  | 'LOW_CONFIDENCE_DETECTION';

export interface TextWarning {
  code: TextWarningCode;
  message: string;
  details?: Record<string, unknown>;
}

export interface TextAnalysis {
  /** Characters typed by the user (markup included). */
  rawChars: number;
  /** Characters billed by the TTS provider. */
  billableChars: number;
  wordCount: number;
  pauseSeconds: number;
  detection: LanguageDetection;
  /** Recommended language (detected if confident, else the selected one). */
  suggestedLanguage: LanguageCode | null;
  mixedSegments: MixedLanguageSegment[];
  estimatedDurationSec: number;
  warnings: TextWarning[];
}

export interface AnalyzeOptions {
  selectedLanguage?: LanguageCode;
  speed?: number;
  maxChars?: number;
  dictionary?: PronunciationEntry[];
}

export function estimateDurationSec(billableChars: number, language: LanguageCode, speed = 1, pauseSeconds = 0): number {
  const cps = CHARS_PER_SECOND[language] * Math.max(0.25, speed);
  return Math.round((billableChars / cps + pauseSeconds) * 10) / 10;
}

export function analyzeText(text: string, opts: AnalyzeOptions = {}): TextAnalysis {
  const detection = detectLanguage(text);
  const supported = detection.language === 'pl' || detection.language === 'uk' || detection.language === 'en';
  const language: LanguageCode = opts.selectedLanguage ?? (supported ? (detection.language as LanguageCode) : 'en');
  const script = buildSpeechScript(text, { language, dictionary: opts.dictionary });
  const pauseSeconds = script.pauses.reduce((s, p) => s + p.seconds, 0);
  const warnings: TextWarning[] = [];

  if (!script.words.length) warnings.push({ code: 'EMPTY', message: 'Text is empty.' });
  if (opts.maxChars && script.billableChars > opts.maxChars) {
    warnings.push({
      code: 'TOO_LONG',
      message: `Text has ${script.billableChars} characters; your plan allows ${opts.maxChars} per generation.`,
      details: { limit: opts.maxChars },
    });
  }
  if (detection.language === 'ru') {
    warnings.push({
      code: 'UNSUPPORTED_LANGUAGE',
      message: 'The text looks Russian. Supported languages are Polish, Ukrainian and English.',
    });
  }
  if (opts.selectedLanguage && supported && detection.language !== opts.selectedLanguage && detection.confidence >= 0.5) {
    warnings.push({
      code: 'LANGUAGE_MISMATCH',
      message: `Text appears to be ${detection.language.toUpperCase()} but ${opts.selectedLanguage.toUpperCase()} is selected.`,
      details: { detected: detection.language, selected: opts.selectedLanguage },
    });
  } else if (script.words.length >= 4 && detection.confidence < 0.25) {
    warnings.push({ code: 'LOW_CONFIDENCE_DETECTION', message: 'Could not reliably detect the language. Please choose it manually.' });
  }
  const mixedSegments = findMixedLanguageSegments(text, language);
  if (mixedSegments.length) {
    warnings.push({
      code: 'MIXED_LANGUAGES',
      message: `${mixedSegments.length} sentence(s) seem to be in another language. They will be read with a ${language.toUpperCase()} voice.`,
      details: { count: mixedSegments.length },
    });
  }

  return {
    rawChars: text.length,
    billableChars: script.billableChars,
    wordCount: script.words.length,
    pauseSeconds,
    detection,
    suggestedLanguage: supported && detection.confidence >= 0.35 ? (detection.language as LanguageCode) : opts.selectedLanguage ?? null,
    mixedSegments,
    estimatedDurationSec: estimateDurationSec(script.billableChars, language, opts.speed ?? 1, pauseSeconds),
    warnings,
  };
}
