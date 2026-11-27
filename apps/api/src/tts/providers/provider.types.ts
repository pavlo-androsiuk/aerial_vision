import type {
  CharAlignment,
  LanguageCode,
  ProviderCapabilities,
  ProviderId,
  ProviderInput,
  ScriptChunk,
  SpeechScript,
  TimedToken,
  VoiceSettings,
} from '@vox/shared';

export interface SynthesisVoice {
  providerVoiceId: string;
  model: string;
  locale: string;
  gender: string;
}

export interface SynthesisRequest {
  script: SpeechScript;
  chunk: ScriptChunk;
  language: LanguageCode;
  voice: SynthesisVoice;
  settings: VoiceSettings;
  /** Neighbouring text improves prosody continuity across chunks (ElevenLabs request stitching). */
  previousText?: string;
  nextText?: string;
  previousRequestIds?: string[];
  signal?: AbortSignal;
}

export type SynthesisAlignment =
  | { kind: 'chars'; input: ProviderInput; data: CharAlignment }
  | { kind: 'words'; data: TimedToken[] };

export interface SynthesisResult {
  audio: Buffer;
  /** File extension of `audio` (mp3 or wav). */
  format: 'mp3' | 'wav';
  alignment?: SynthesisAlignment;
  requestId?: string;
}

export interface TtsProviderAdapter {
  readonly id: ProviderId;
  readonly displayName: string;
  readonly capabilities: ProviderCapabilities;
  isConfigured(): boolean;
  synthesize(req: SynthesisRequest): Promise<SynthesisResult>;
}

/** Provider error with retry semantics for the queue. */
export class ProviderError extends Error {
  constructor(
    readonly provider: ProviderId,
    readonly status: number,
    message: string,
    readonly retryable: boolean,
    readonly code = 'PROVIDER_ERROR',
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export async function providerFetch(
  provider: ProviderId,
  url: string,
  init: RequestInit & { timeoutMs?: number },
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 120_000);
  const outer = init.signal;
  const onAbort = () => controller.abort();
  outer?.addEventListener('abort', onAbort);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      const body = (await res.text().catch(() => '')).slice(0, 500);
      const retryable = res.status === 429 || res.status >= 500;
      const code =
        res.status === 401 || res.status === 403
          ? 'PROVIDER_AUTH'
          : res.status === 429
            ? 'PROVIDER_RATE_LIMIT'
            : res.status === 422 || res.status === 400
              ? 'PROVIDER_REJECTED'
              : 'PROVIDER_ERROR';
      throw new ProviderError(provider, res.status, `${provider} responded ${res.status}: ${body}`, retryable, code);
    }
    return res;
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    throw new ProviderError(provider, 0, `${provider} request failed: ${(e as Error).message}`, true, 'PROVIDER_NETWORK');
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  }
}
