/**
 * Seed catalogue.
 *
 * Voice selection: native speakers from the ElevenLabs Voice Library (filtered by language,
 * gender and use-case, ranked by usage), not English voices speaking Polish/Ukrainian with an
 * accent. Alternatives from Google / Azure / OpenAI are seeded DISABLED – enable them after
 * running a quality evaluation in the admin panel (they need their own API keys).
 *
 * Prices are list prices at the time of writing (USD per 1M characters) and MUST be verified
 * against your own contracts in the admin panel → Providers.
 */

export interface SeedVoice {
  name: string;
  provider: 'elevenlabs' | 'google' | 'azure' | 'openai';
  providerVoiceId: string;
  providerModel?: string | null;
  language: 'pl' | 'uk' | 'en';
  locale: 'pl-PL' | 'uk-UA' | 'en-US' | 'en-GB';
  gender: 'female' | 'male';
  profile: 'news' | 'calm' | 'commercial';
  tier: 'basic' | 'standard' | 'premium';
  description: string;
  enabled: boolean;
}

export const PROFILE_SETTINGS = {
  news: { speed: 1, stability: 0.6, similarity: 0.8, style: 0.1, pitch: 0 },
  calm: { speed: 0.97, stability: 0.7, similarity: 0.75, style: 0, pitch: 0 },
  commercial: { speed: 1.05, stability: 0.38, similarity: 0.8, style: 0.45, pitch: 0 },
} as const;

const el = (
  name: string,
  id: string,
  language: SeedVoice['language'],
  locale: SeedVoice['locale'],
  gender: SeedVoice['gender'],
  profile: SeedVoice['profile'],
  description: string,
  tier: SeedVoice['tier'] = profile === 'calm' ? 'basic' : 'standard',
  providerModel: string | null = null,
): SeedVoice => ({ name, provider: 'elevenlabs', providerVoiceId: id, providerModel, language, locale, gender, profile, tier, description, enabled: true });

export const VOICES: SeedVoice[] = [
  // ---------------- Polish (native speakers)
  el('Joanna', 'H3IcxEgdFxIEJAqMc0Bc', 'pl', 'pl-PL', 'female', 'news', 'Czysty, wyraźny głos – serwisy informacyjne i materiały firmowe.'),
  el('Magdalena', 'N0GCuK2B0qwWozQNTS8F', 'pl', 'pl-PL', 'female', 'calm', 'Spokojna, ciepła narracja – opowieści, poradniki, audiobooki.'),
  el('Aneta', 'Pid5DJleNF2sxsuF6YKD', 'pl', 'pl-PL', 'female', 'commercial', 'Energiczny, pewny siebie głos reklamowy.'),
  el('Daniel', 'xAVsdcJvD1uegu8lFEE2', 'pl', 'pl-PL', 'male', 'news', 'Profesjonalny głos lektorski – wiadomości i prezentacje.'),
  el('Adam', 'hIssydxXZ1WuDorjx6Ic', 'pl', 'pl-PL', 'male', 'calm', 'Głęboki, spokojny głos narratora.'),
  el('Kamil', 'mr1ubFaLs5xVrh1EqWtc', 'pl', 'pl-PL', 'male', 'commercial', 'Ekspresyjny, radosny głos do reklam i social media.'),
  // ---------------- Ukrainian (native speakers)
  el('Марія', '2OXYbN1uGomXXJtv9Dq6', 'uk', 'uk-UA', 'female', 'news', 'Професійний, гармонійний голос для новин і навчання.'),
  el('Віра', 'nCqaTnIbLdME87OuQaZY', 'uk', 'uk-UA', 'female', 'calm', 'Природний молодий голос оповідачки.'),
  el('Анна', '2o2uQnlGaNuV3ObRpxXt', 'uk', 'uk-UA', 'female', 'commercial', 'Яскравий, виразний рекламний голос.'),
  el('Олексій', '9Sj8ugvpK1DmcAXyvi3a', 'uk', 'uk-UA', 'male', 'news', 'Впевнений і чіткий дикторський голос.'),
  el('Євген', 'Ntd0iVwICtUtA6Fvx27M', 'uk', 'uk-UA', 'male', 'calm', 'Спокійний, насичений голос оповідача.'),
  el('Андрій', 'hWHihsTve3RbzG4PHDBQ', 'uk', 'uk-UA', 'male', 'commercial', 'Рекламний диктор – динамічно та переконливо.'),
  // ---------------- English – American
  el('Matilda', 'XrExE9yKIg1WjnnlVkGX', 'en', 'en-US', 'female', 'news', 'Knowledgeable, professional American narrator.'),
  el('Sarah', 'EXAVITQu4vr4xnSDxMaL', 'en', 'en-US', 'female', 'calm', 'Mature, reassuring and confident.'),
  el('Laura', 'FGY2WhTYpPnrIDTdsKH5', 'en', 'en-US', 'female', 'commercial', 'Enthusiastic social-media voice.'),
  el('Brian', 'nPczCjzI2devNBz1zQrb', 'en', 'en-US', 'male', 'news', 'Deep, resonant broadcast voice.'),
  el('Chris', 'iP95p4xoKVk53GoZ742B', 'en', 'en-US', 'male', 'calm', 'Charming and down-to-earth.'),
  el('Liam', 'TX3LPaxmHKxFdv7VOQHJ', 'en', 'en-US', 'male', 'commercial', 'Energetic creator voice.'),
  // ---------------- English – British
  el('Alice', 'Xb7hH8MSUJpSbSDYk0k2', 'en', 'en-GB', 'female', 'news', 'Clear, engaging British presenter.'),
  el('Lily', 'pFZP5JQG7iQjIQuC4Bku', 'en', 'en-GB', 'female', 'calm', 'Velvety British narration.'),
  el('Lucy', 'Gv42yFG3G6CHLsU5y8g6', 'en', 'en-GB', 'female', 'commercial', 'Charming, upbeat British voice.'),
  el('Daniel (UK)', 'onwK4e9ZLuTAKqWW03F9', 'en', 'en-GB', 'male', 'news', 'Steady British broadcaster.'),
  el('George', 'JBFqnCBsd6RMkjVDRZzb', 'en', 'en-GB', 'male', 'calm', 'Warm, captivating British storyteller.'),
  el('Jamie', 'llNlEi50DSCIEuoOIaH7', 'en', 'en-GB', 'male', 'commercial', 'Upbeat British ad voice.'),
  // ---------------- Premium (BUSINESS): expressive model variants
  el('Magdalena Studio', 'N0GCuK2B0qwWozQNTS8F', 'pl', 'pl-PL', 'female', 'calm', 'Model ekspresyjny (v3) – bogatsza intonacja i emocje.', 'premium', 'eleven_v3'),
  el('Adam Studio', 'hIssydxXZ1WuDorjx6Ic', 'pl', 'pl-PL', 'male', 'calm', 'Model ekspresyjny (v3) – bogatsza intonacja i emocje.', 'premium', 'eleven_v3'),
  el('Віра Studio', 'nCqaTnIbLdME87OuQaZY', 'uk', 'uk-UA', 'female', 'calm', 'Експресивна модель (v3).', 'premium', 'eleven_v3'),
  el('George Studio', 'JBFqnCBsd6RMkjVDRZzb', 'en', 'en-GB', 'male', 'calm', 'Expressive model (v3).', 'premium', 'eleven_v3'),

  // ---------------- Alternatives (disabled until evaluated & keys configured)
  ...(
    [
      ['Zofia (Azure)', 'azure', 'pl-PL-ZofiaNeural', 'pl', 'pl-PL', 'female', 'news'],
      ['Agnieszka (Azure)', 'azure', 'pl-PL-AgnieszkaNeural', 'pl', 'pl-PL', 'female', 'calm'],
      ['Marek (Azure)', 'azure', 'pl-PL-MarekNeural', 'pl', 'pl-PL', 'male', 'news'],
      ['Поліна (Azure)', 'azure', 'uk-UA-PolinaNeural', 'uk', 'uk-UA', 'female', 'news'],
      ['Остап (Azure)', 'azure', 'uk-UA-OstapNeural', 'uk', 'uk-UA', 'male', 'news'],
      ['Jenny (Azure)', 'azure', 'en-US-JennyNeural', 'en', 'en-US', 'female', 'news'],
      ['Guy (Azure)', 'azure', 'en-US-GuyNeural', 'en', 'en-US', 'male', 'news'],
      ['Sonia (Azure)', 'azure', 'en-GB-SoniaNeural', 'en', 'en-GB', 'female', 'news'],
      ['Ryan (Azure)', 'azure', 'en-GB-RyanNeural', 'en', 'en-GB', 'male', 'news'],
      ['Wavenet A (Google)', 'google', 'pl-PL-Wavenet-A', 'pl', 'pl-PL', 'female', 'calm'],
      ['Wavenet B (Google)', 'google', 'pl-PL-Wavenet-B', 'pl', 'pl-PL', 'male', 'calm'],
      ['Wavenet A (Google)', 'google', 'uk-UA-Wavenet-A', 'uk', 'uk-UA', 'female', 'calm'],
      ['Neural2 F (Google)', 'google', 'en-US-Neural2-F', 'en', 'en-US', 'female', 'calm'],
      ['Neural2 D (Google)', 'google', 'en-US-Neural2-D', 'en', 'en-US', 'male', 'calm'],
      ['Neural2 A (Google)', 'google', 'en-GB-Neural2-A', 'en', 'en-GB', 'female', 'calm'],
      ['Neural2 B (Google)', 'google', 'en-GB-Neural2-B', 'en', 'en-GB', 'male', 'calm'],
      ['Nova (OpenAI)', 'openai', 'nova', 'en', 'en-US', 'female', 'calm'],
      ['Onyx (OpenAI)', 'openai', 'onyx', 'en', 'en-US', 'male', 'news'],
    ] as const
  ).map(
    ([name, provider, id, language, locale, gender, profile]): SeedVoice => ({
      name,
      provider,
      providerVoiceId: id,
      providerModel: null,
      language,
      locale,
      gender,
      profile,
      tier: 'standard',
      description: 'Alternative provider voice – evaluate before enabling.',
      enabled: false,
    }),
  ),
];

export const PROVIDERS = [
  {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    enabled: true,
    priority: { pl: 1, uk: 1, en: 1 },
    defaultModels: { pl: 'eleven_multilingual_v2', uk: 'eleven_multilingual_v2', en: 'eleven_multilingual_v2' },
    pricing: {
      eleven_multilingual_v2: { usdPerMillionChars: 165, creditMultiplier: 1 },
      eleven_v3: { usdPerMillionChars: 165, creditMultiplier: 1 },
      eleven_flash_v2_5: { usdPerMillionChars: 82.5, creditMultiplier: 0.5 },
      eleven_turbo_v2_5: { usdPerMillionChars: 82.5, creditMultiplier: 0.5 },
    },
  },
  {
    id: 'google',
    name: 'Google Cloud TTS',
    enabled: true,
    priority: { pl: 3, uk: 3, en: 2 },
    defaultModels: { pl: 'wavenet', uk: 'wavenet', en: 'neural2' },
    pricing: {
      wavenet: { usdPerMillionChars: 16, creditMultiplier: 0.25 },
      neural2: { usdPerMillionChars: 16, creditMultiplier: 0.25 },
      chirp3_hd: { usdPerMillionChars: 30, creditMultiplier: 0.3 },
    },
  },
  {
    id: 'azure',
    name: 'Azure AI Speech',
    enabled: true,
    priority: { pl: 2, uk: 2, en: 3 },
    defaultModels: { pl: 'neural', uk: 'neural', en: 'neural' },
    pricing: { neural: { usdPerMillionChars: 16, creditMultiplier: 0.25 } },
  },
  {
    id: 'openai',
    name: 'OpenAI TTS',
    enabled: true,
    priority: { pl: 9, uk: 9, en: 4 },
    defaultModels: { pl: 'gpt-4o-mini-tts', uk: 'gpt-4o-mini-tts', en: 'gpt-4o-mini-tts' },
    pricing: {
      'gpt-4o-mini-tts': { usdPerMillionChars: 15, creditMultiplier: 0.25 },
      'tts-1-hd': { usdPerMillionChars: 30, creditMultiplier: 0.3 },
    },
  },
];

export const REVENUECAT_ENTITLEMENTS: Record<string, string | null> = { FREE: null, PRO: 'pro', BUSINESS: 'business' };

/** Procedurally generated library backgrounds (no third-party copyright). */
export const LIBRARY_BACKGROUNDS = [
  { name: 'Violet Studio', category: 'Gradients', tier: 'basic', kind: 'image', lavfi: 'gradients=s=1080x1920:c0=0x1a0b3d:c1=0x6d28d9:c2=0x0b0b10:x0=0:y0=0:x1=1080:y1=1920:n=3:type=linear', seconds: 0 },
  { name: 'Graphite', category: 'Gradients', tier: 'basic', kind: 'image', lavfi: 'gradients=s=1080x1920:c0=0x2b2b33:c1=0x0b0b0f:x0=540:y0=600:x1=540:y1=1920:type=radial', seconds: 0 },
  { name: 'Silver Mist', category: 'Gradients', tier: 'basic', kind: 'image', lavfi: 'gradients=s=1080x1920:c0=0x8e8e9a:c1=0x1c1c22:c2=0x3b3550:n=3:type=linear', seconds: 0 },
  { name: 'Aurora Flow', category: 'Motion', tier: 'pro', kind: 'video', lavfi: 'gradients=s=1080x1920:c0=0x4c1d95:c1=0x0ea5e9:c2=0x111827:n=3:speed=0.012:type=radial:r=30', seconds: 8 },
  { name: 'Night Pulse', category: 'Motion', tier: 'pro', kind: 'video', lavfi: 'gradients=s=1080x1920:c0=0x0b0b10:c1=0x7c3aed:c2=0x0b0b10:n=3:speed=0.02:type=spiral:r=30', seconds: 8 },
  { name: 'Ember', category: 'Motion', tier: 'pro', kind: 'video', lavfi: 'gradients=s=1080x1920:c0=0x1f0a0a:c1=0xb45309:c2=0x450a0a:n=3:speed=0.015:type=linear:r=30', seconds: 8 },
] as const;
