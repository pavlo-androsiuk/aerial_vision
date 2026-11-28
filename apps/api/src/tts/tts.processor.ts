import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, UnrecoverableError } from 'bullmq';
import { promises as fs } from 'node:fs';
import { LanguageCode, PronunciationEntry, voiceSettingsSchema } from '@vox/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { StorageKeys, StorageService } from '../storage/storage.service';
import { PushService } from '../notifications/push.service';
import { ErrorReporter } from '../errors/error-reporter.service';
import { QUEUES } from '../queue/queues';
import { ProviderError } from './providers/provider.types';
import { ProviderRegistry } from './provider-registry.service';
import { TtsPipelineService } from './tts-pipeline.service';
import { ProviderBudgetService } from './provider-budget.service';

const MESSAGES: Record<string, { ok: [string, string]; fail: [string, string] }> = {
  pl: { ok: ['Nagranie gotowe 🎙️', 'Twoje nagranie lektorskie jest gotowe.'], fail: ['Nie udało się wygenerować nagrania', 'Spróbuj ponownie – limit nie został pobrany.'] },
  uk: { ok: ['Озвучення готове 🎙️', 'Ваше озвучення готове.'], fail: ['Не вдалося створити озвучення', 'Спробуйте ще раз – ліміт не списано.'] },
  en: { ok: ['Voice-over ready 🎙️', 'Your voice-over is ready.'], fail: ['Generation failed', 'Please try again – no credits were used.'] },
};

@Processor(QUEUES.tts, { concurrency: Number(process.env.TTS_CONCURRENCY ?? 4) })
export class TtsProcessor extends WorkerHost {
  private readonly logger = new Logger(TtsProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly pipeline: TtsPipelineService,
    private readonly registry: ProviderRegistry,
    private readonly storage: StorageService,
    private readonly push: PushService,
    private readonly reporter: ErrorReporter,
    private readonly budget: ProviderBudgetService,
  ) {
    super();
  }

  async process(job: Job<{ jobId: string }>): Promise<void> {
    const tts = await this.prisma.ttsJob.findUnique({ where: { id: job.data.jobId } });
    if (!tts || tts.status === 'CANCELED' || tts.status === 'COMPLETED') return;
    await this.prisma.ttsJob.update({
      where: { id: tts.id },
      data: { status: 'PROCESSING', attempts: { increment: 1 }, startedAt: tts.startedAt ?? new Date(), progress: 5 },
    });

    const voice = await this.prisma.voice.findUnique({ where: { id: tts.voiceId }, include: { ttsProvider: true } });
    if (!voice) return this.fail(job, tts.id, new UnrecoverableError('Voice no longer exists'), 'VOICE_REMOVED');

    let lastProgress = 5;
    try {
      // If the provider was disabled after queuing, transparently use an equivalent voice.
      let v = voice;
      if (!voice.ttsProvider.enabled || !this.registry.adapter(voice.provider).isConfigured()) {
        const fb = await this.registry.findFallbackVoice(voice);
        if (!fb) throw new ProviderError('elevenlabs', 503, 'No TTS provider available for this voice', true, 'PROVIDER_UNAVAILABLE');
        v = await this.prisma.voice.findUniqueOrThrow({ where: { id: fb.id }, include: { ttsProvider: true } });
      }
      const model = this.registry.modelFor(v, v.ttsProvider);
      const out = await this.pipeline.run({
        text: tts.text,
        language: tts.language as LanguageCode,
        provider: v.provider,
        voice: { providerVoiceId: v.providerVoiceId, model, locale: v.locale, gender: v.gender },
        settings: voiceSettingsSchema.parse(tts.settings ?? {}),
        dictionary: (tts.dictionary ?? []) as unknown as PronunciationEntry[],
        expandAbbreviations: tts.expandAbbreviations,
        onProgress: async (f) => {
          const p = Math.round(5 + f * 85);
          if (p - lastProgress >= 5) {
            lastProgress = p;
            await this.prisma.ttsJob.update({ where: { id: tts.id }, data: { progress: p } });
            await job.updateProgress(p);
          }
        },
      });
      const key = StorageKeys.ttsAudio(tts.userId, tts.id);
      try {
        await this.storage.putFile(key, out.audioPath, 'audio/mpeg');
      } finally {
        await fs.rm(out.workDir, { recursive: true, force: true });
      }
      const pricing = this.registry.pricingFor(v.ttsProvider, model);
      const costUsd = (out.billableChars * pricing.usdPerMillionChars) / 1e6;
      const updated = await this.prisma.ttsJob.updateMany({
        where: { id: tts.id, status: 'PROCESSING' },
        data: {
          status: 'COMPLETED',
          progress: 100,
          audioKey: key,
          durationSec: out.durationSec,
          wordTimings: out.words as unknown as object,
          alignmentSource: out.alignmentSource,
          provider: v.provider,
          voiceId: v.id,
          model,
          costUsd,
          creditsCharged: tts.credits,
          completedAt: new Date(),
          errorCode: null,
          errorMessage: null,
        },
      });
      if (updated.count === 0) {
        await this.storage.delete(key);
        return;
      }
      await this.plans.commitCredits(tts.userId, tts.creditsPeriodStart, tts.credits, tts.credits, costUsd, true);
      await this.budget.afterSpend(v.provider).catch(() => undefined);
      if (tts.projectId) await this.attachToProject(tts.projectId, tts.id);
      await this.notify(tts.userId, tts.id, true);
    } catch (e) {
      const retryable = e instanceof ProviderError ? e.retryable : !(e instanceof UnrecoverableError);
      const willRetry = retryable && job.attemptsMade + 1 < (job.opts.attempts ?? 1);
      if (willRetry) {
        await this.prisma.ttsJob.update({
          where: { id: tts.id },
          data: { status: 'QUEUED', errorCode: (e as { code?: string }).code ?? 'RETRYING', errorMessage: (e as Error).message.slice(0, 500) },
        });
        throw e;
      }
      return this.fail(job, tts.id, e as Error, (e as { code?: string }).code);
    }
  }

  private async attachToProject(projectId: string, ttsJobId: string) {
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) return;
    const composition = (project.composition ?? {}) as Record<string, unknown>;
    const voiceTrack = { ...((composition.voice as object) ?? {}), ttsJobId };
    await this.prisma.project.update({
      where: { id: projectId },
      data: { lastTtsJobId: ttsJobId, composition: { ...composition, voice: voiceTrack }, version: { increment: 1 } },
    });
  }

  private async fail(job: Job, ttsId: string, error: Error, code?: string): Promise<void> {
    const tts = await this.prisma.ttsJob.update({
      where: { id: ttsId },
      data: { status: 'FAILED', errorCode: code ?? 'GENERATION_FAILED', errorMessage: error.message.slice(0, 500), progress: 0 },
    });
    await this.plans.releaseCredits(tts.userId, tts.creditsPeriodStart, tts.credits);
    await this.reporter.report('tts', error, { ttsJobId: ttsId, provider: tts.provider, attempts: job.attemptsMade + 1 }, tts.userId);
    await this.notify(tts.userId, ttsId, false);
    this.logger.error(`TTS job ${ttsId} failed: ${error.message}`);
  }

  private async notify(userId: string, jobId: string, ok: boolean) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { appLanguage: true } });
    const m = MESSAGES[user?.appLanguage ?? 'pl'] ?? MESSAGES.pl!;
    const [title, body] = ok ? m.ok : m.fail;
    await this.push.notifyUser(userId, title, body, { type: 'tts', jobId, status: ok ? 'COMPLETED' : 'FAILED' });
  }
}
