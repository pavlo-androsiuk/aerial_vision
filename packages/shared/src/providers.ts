import { ProviderId } from './constants';

/**
 * What each TTS provider supports. The mobile editor shows a control (pitch, expression, …)
 * only when the provider behind the selected voice supports it.
 */
export interface ProviderCapabilities {
  speed: { min: number; max: number } | null;
  /** Semitones. */
  pitch: { min: number; max: number } | null;
  stability: boolean;
  similarity: boolean;
  /** Expressiveness / emotion control. */
  style: boolean;
  pauses: 'native' | 'ssml' | 'none';
  /** 'native' = provider returns timestamps; 'forced-alignment' = we align afterwards. */
  wordTimestamps: 'native' | 'forced-alignment';
  /** Characters per request we send (chunking threshold – lower than hard API limits for prosody quality). */
  chunkChars: number;
  /** Provider can be told the language explicitly (prevents accidental language switching). */
  languageLock: boolean;
}

export const PROVIDER_CAPABILITIES: Record<ProviderId, ProviderCapabilities> = {
  elevenlabs: {
    speed: { min: 0.7, max: 1.2 },
    pitch: null,
    stability: true,
    similarity: true,
    style: true,
    pauses: 'native',
    wordTimestamps: 'native',
    chunkChars: 2500,
    languageLock: true,
  },
  google: {
    speed: { min: 0.5, max: 2 },
    pitch: { min: -12, max: 12 },
    stability: false,
    similarity: false,
    style: false,
    pauses: 'ssml',
    wordTimestamps: 'native',
    chunkChars: 1500,
    languageLock: true,
  },
  azure: {
    speed: { min: 0.5, max: 2 },
    pitch: { min: -12, max: 12 },
    stability: false,
    similarity: false,
    style: true,
    pauses: 'ssml',
    wordTimestamps: 'forced-alignment',
    chunkChars: 3000,
    languageLock: true,
  },
  openai: {
    speed: { min: 0.5, max: 2 },
    pitch: null,
    stability: false,
    similarity: false,
    style: false,
    pauses: 'none',
    wordTimestamps: 'forced-alignment',
    chunkChars: 3500,
    languageLock: false,
  },
};

export function clampToCapability(value: number, range: { min: number; max: number } | null, fallback: number): number {
  if (!range) return fallback;
  return Math.min(range.max, Math.max(range.min, value));
}
