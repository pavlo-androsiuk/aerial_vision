import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { promises as fs } from 'node:fs';
import { LanguageCode, voiceSettingsSchema } from '@vox/shared';
import { PrismaService } from '../prisma/prisma.service';
import { StorageKeys, StorageService } from '../storage/storage.service';
import { ProviderRegistry } from '../tts/provider-registry.service';
import { TtsPipelineService } from '../tts/tts-pipeline.service';
import { AlignmentService, wordErrorRate } from '../tts/alignment.service';
import { QUEUES } from '../queue/queues';

@Processor(QUEUES.evaluation, { concurrency: 2 })
export class EvaluationProcessor extends WorkerHost {
  private readonly logger = new Logger(EvaluationProcessor.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly registry: ProviderRegistry,
    private readonly pipeline: TtsPipelineService,
    private readonly alignment: AlignmentService,
  ) {
    super();
  }

  async process(job: Job<{ sampleId: string }>): Promise<void> {
    const s = await this.prisma.evaluationSample.findUnique({ where: { id: job.data.sampleId }, include: { evaluation: true } });
    if (!s || s.status === 'COMPLETED') return;
    const voice = await this.prisma.voice.findUnique({ where: { id: s.voiceId }, include: { ttsProvider: true } });
    if (!voice) {
      await this.prisma.evaluationSample.update({ where: { id: s.id }, data: { status: 'FAILED', error: 'Voice deleted' } });
      return;
    }
    await this.prisma.evaluationSample.update({ where: { id: s.id }, data: { status: 'PROCESSING' } });
    const t0 = Date.now();
    try {
      const out = await this.pipeline.run({
        text: s.evaluation.text,
        language: s.evaluation.language as LanguageCode,
        provider: voice.provider,
        voice: { providerVoiceId: voice.providerVoiceId, model: s.model, locale: voice.locale, gender: voice.gender },
        settings: voiceSettingsSchema.parse(voice.defaultSettings ?? {}),
      });
      const latencyMs = Date.now() - t0;
      const key = StorageKeys.evaluation(s.evaluationId, s.id);
      const audio = await fs.readFile(out.audioPath);
      await this.storage.putBuffer(key, audio, 'audio/mpeg');
      await fs.rm(out.workDir, { recursive: true, force: true });
      let transcript: string | null = null;
      let wer: number | null = null;
      if (this.alignment.isAvailable()) {
        try {
          const stt = await this.alignment.transcribe(audio, s.evaluation.language);
          transcript = stt.text;
          wer = wordErrorRate(out.script.spokenText, stt.text);
        } catch (e) {
          this.logger.warn(`STT failed for sample ${s.id}: ${(e as Error).message}`);
        }
      }
      const pricing = this.registry.pricingFor(voice.ttsProvider, s.model);
      await this.prisma.evaluationSample.update({
        where: { id: s.id },
        data: {
          status: 'COMPLETED',
          audioKey: key,
          durationSec: out.durationSec,
          latencyMs,
          costUsd: (out.billableChars * pricing.usdPerMillionChars) / 1e6,
          transcript,
          wer,
          alignmentSource: out.alignmentSource,
        },
      });
      if (wer !== null) await this.prisma.voice.update({ where: { id: voice.id }, data: { lastWer: wer } });
    } catch (e) {
      await this.prisma.evaluationSample.update({ where: { id: s.id }, data: { status: 'FAILED', error: (e as Error).message.slice(0, 500) } });
      throw e;
    }
  }
}
