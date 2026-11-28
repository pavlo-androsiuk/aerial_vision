import { describe, expect, it } from 'vitest';
import {
  createTtsJobSchema,
  creditsFor,
  DEFAULT_PLANS,
  defaultComposition,
  dimensionsFor,
  providerCostUsd,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  videoCompositionSchema,
  worstCaseMonthlyCostUsd,
  zodFieldErrors,
} from '../src';

describe('schemas', () => {
  it('validates registration with consents and a strong password', () => {
    const ok = registerSchema.safeParse({ email: ' Jan@Example.COM ', password: 'bezpieczne123', acceptTerms: true, acceptPrivacy: true });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.email).toBe('jan@example.com');
    const bad = registerSchema.safeParse({ email: 'x', password: 'short', acceptTerms: false, acceptPrivacy: true });
    expect(bad.success).toBe(false);
    if (!bad.success) {
      const errs = zodFieldErrors(bad.error);
      expect(Object.keys(errs)).toEqual(expect.arrayContaining(['email', 'password', 'acceptTerms']));
    }
  });

  it('accepts a link token or e-mail + 6-digit code for verification and reset', () => {
    expect(verifyEmailSchema.safeParse({ token: 'x'.repeat(43) }).success).toBe(true);
    expect(verifyEmailSchema.safeParse({ email: 'a@b.pl', code: '012345' }).success).toBe(true);
    expect(verifyEmailSchema.safeParse({ email: 'a@b.pl', code: '12345' }).success).toBe(false);
    expect(verifyEmailSchema.safeParse({ email: 'a@b.pl' }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ email: 'a@b.pl', code: '123456', password: 'NoweHaslo123' }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ token: 'x'.repeat(43), password: 'short' }).success).toBe(false);
  });

  it('fills TTS job defaults', () => {
    const job = createTtsJobSchema.parse({ text: 'Cześć', language: 'pl', voiceId: 'v1' });
    expect(job.settings.speed).toBe(1);
    expect(job.dictionary).toEqual([]);
    expect(job.expandAbbreviations).toBe(true);
  });

  it('builds a full default composition', () => {
    const c = defaultComposition();
    expect(c.aspectRatio).toBe('9:16');
    expect(c.captions.presetId).toBe('dynamic-karaoke');
    expect(c.background.type).toBe('color');
    expect(videoCompositionSchema.safeParse({ ...c, aspectRatio: '21:9' }).success).toBe(false);
  });

  it('computes even output dimensions', () => {
    expect(dimensionsFor('9:16', 1080)).toEqual({ width: 1080, height: 1920 });
    expect(dimensionsFor('4:5', 720)).toEqual({ width: 720, height: 900 });
    expect(dimensionsFor('16:9', 720)).toEqual({ width: 1280, height: 720 });
  });
});

describe('billing', () => {
  it('charges credits by provider cost multiplier', () => {
    expect(creditsFor(1000, 1)).toBe(1000);
    expect(creditsFor(1000, 0.5)).toBe(500);
    expect(creditsFor(0)).toBe(1);
    expect(providerCostUsd(1_000_000, 30)).toBe(30);
  });

  it('plans never promise unlimited generation and stay profitable at list price', () => {
    for (const plan of Object.values(DEFAULT_PLANS)) {
      expect(Number.isFinite(plan.monthlyCredits)).toBe(true);
      if (plan.priceMonthlyUsd > 0) {
        // App-store fee 30%, worst case: every credit spent on ElevenLabs Multilingual at the
        // Scale-tier rate (~$165 per 1M characters).
        const net = plan.priceMonthlyUsd * 0.7;
        expect(worstCaseMonthlyCostUsd(plan, 165)).toBeLessThan(net);
      }
    }
  });
});
