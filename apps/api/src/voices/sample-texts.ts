import type { LanguageCode, VoiceProfile } from '@vox/shared';

/** Standardised sample sentences so voices can be compared fairly in the library. */
export const SAMPLE_TEXTS: Record<LanguageCode, Record<VoiceProfile, string>> = {
  pl: {
    news: 'Dzień dobry. W dzisiejszym wydaniu: nowe dane o gospodarce, pogoda na weekend i najważniejsze wydarzenia z kraju.',
    calm: 'Usiądź wygodnie i weź głęboki oddech. Opowiem ci spokojnie, krok po kroku, jak powstaje dobra historia.',
    commercial: 'Nowość! Twórz profesjonalne nagrania lektorskie w kilka sekund. Sprawdź VOX STUDIO już dziś!',
  },
  uk: {
    news: 'Добрий день. У сьогоднішньому випуску: нові економічні дані, прогноз погоди на вихідні та головні події країни.',
    calm: "Влаштовуйтеся зручніше і зробіть глибокий вдих. Я спокійно розповім вам, як народжується гарна історія.",
    commercial: 'Новинка! Створюйте професійні озвучення за лічені секунди. Спробуйте VOX STUDIO вже сьогодні!',
  },
  en: {
    news: "Good evening. In tonight's headlines: new economic figures, the weekend weather and the stories that matter most.",
    calm: "Settle in and take a deep breath. Let me walk you through, step by step, how a great story comes together.",
    commercial: 'Brand new! Create studio-quality voice-overs in seconds. Try VOX STUDIO today!',
  },
};
