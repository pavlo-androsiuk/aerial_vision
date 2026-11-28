import { Global, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { QUEUES } from '../queue/queues';
import { AlignmentService } from './alignment.service';
import { ProviderRegistry } from './provider-registry.service';
import { AzureTtsProvider } from './providers/azure.provider';
import { ElevenLabsProvider } from './providers/elevenlabs.provider';
import { GoogleTtsProvider } from './providers/google.provider';
import { OpenAiTtsProvider } from './providers/openai.provider';
import { TtsController } from './tts.controller';
import { TtsPipelineService } from './tts-pipeline.service';
import { TtsService } from './tts.service';
import { ProviderBudgetService } from './provider-budget.service';

@Global()
@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.tts })],
  controllers: [TtsController],
  providers: [
    ElevenLabsProvider,
    GoogleTtsProvider,
    AzureTtsProvider,
    OpenAiTtsProvider,
    ProviderRegistry,
    AlignmentService,
    TtsPipelineService,
    TtsService,
    ProviderBudgetService,
  ],
  exports: [BullModule, ProviderRegistry, AlignmentService, TtsPipelineService, TtsService, ProviderBudgetService],
})
export class TtsModule {}
