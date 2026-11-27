import { Injectable, Logger } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  AlignmentSource,
  buildSpeechScript,
  chunkScript,
  estimateTimings,
  finalizeTimings,
  LanguageCode,
  PronunciationEntry,
  SpeechScript,
  timingsFromCharAlignment,
  timingsFromWordAlignment,
  VoiceSettings,
  WordTiming,
} from '@vox/shared';
import { FfmpegService } from '../ffmpeg/ffmpeg.service';
import { AlignmentService } from './alignment.service';
import { ProviderRegistry } from './provider-registry.service';
import { SynthesisVoice } from './providers/provider.types';

export interface PipelineInput {
  text: string;
  language: LanguageCode;
  provider: string;
  voice: SynthesisVoice;
  settings: VoiceSettings;
  dictionary?: PronunciationEntry[];
  expandAbbreviations?: boolean;
  onProgress?: (fraction: number) => Promise<void> | void;
  signal?: AbortSignal;
}

export interface PipelineOutput {
  /** Path to the final MP3 (caller uploads and deletes the work dir). */
  audioPath: string;
  workDir: string;
  durationSec: number;
  words: WordTiming[];
  alignmentSource: AlignmentSource;
  script: SpeechScript;
  billableChars: number;
  requestIds: string[];
}

const RANK: Record<AlignmentSource, number> = { PROVIDER: 0, FORCED_ALIGNMENT: 1, ESTIMATED: 2 };

/**
 * Text → audio + word timestamps.
 *  1. Build the speech script (pronunciation dictionary, abbreviations, pauses).
 *  2. Split long text into provider-sized chunks at sentence boundaries.
 *  3. Synthesize each chunk; collect provider timestamps (chars or words).
 *  4. If the provider gives no timestamps → forced alignment; if unavailable → estimate (flagged).
 *  5. Concatenate chunks and offset timestamps by real chunk durations (ffprobe).
 */
@Injectable()
export class TtsPipelineService {
  private readonly logger = new Logger(TtsPipelineService.name);
  constructor(
    private readonly registry: ProviderRegistry,
    private readonly alignment: AlignmentService,
    private readonly ffmpeg: FfmpegService,
  ) {}

  buildScript(input: Pick<PipelineInput, 'text' | 'language' | 'dictionary' | 'expandAbbreviations'>): SpeechScript {
    return buildSpeechScript(input.text, {
      language: input.language,
      dictionary: input.dictionary,
      expandAbbreviations: input.expandAbbreviations ?? true,
    });
  }

  async run(input: PipelineInput): Promise<PipelineOutput> {
    const adapter = this.registry.adapter(input.provider);
    const script = this.buildScript(input);
    if (!script.words.length) throw new Error('Text contains no words');
    const chunks = chunkScript(script, adapter.capabilities.chunkChars);
    const workDir = join(tmpdir(), `vox-tts-${randomUUID()}`);
    await fs.mkdir(workDir, { recursive: true });

    const files: string[] = [];
    const words: WordTiming[] = [];
    const requestIds: string[] = [];
    let offset = 0;
    let source: AlignmentSource = 'PROVIDER';

    try {
      for (const chunk of chunks) {
        const range = { firstWord: chunk.firstWord, lastWord: chunk.lastWord };
        const prev = chunks[chunk.index - 1];
        const next = chunks[chunk.index + 1];
        const result = await adapter.synthesize({
          script,
          chunk,
          language: input.language,
          voice: input.voice,
          settings: input.settings,
          previousText: prev ? script.spokenText.slice(prev.start, prev.end) : undefined,
          nextText: next ? script.spokenText.slice(next.start, next.end) : undefined,
          previousRequestIds: requestIds.length ? requestIds : undefined,
          signal: input.signal,
        });
        if (result.requestId) requestIds.push(result.requestId);
        const file = join(workDir, `chunk-${chunk.index}.${result.format}`);
        await fs.writeFile(file, result.audio);
        files.push(file);
        const duration = await this.ffmpeg.durationOf(file);

        let chunkWords: WordTiming[] | null = null;
        let chunkSource: AlignmentSource = 'PROVIDER';
        if (result.alignment?.kind === 'chars') {
          chunkWords = timingsFromCharAlignment(script, result.alignment.input, result.alignment.data, range, offset);
        } else if (result.alignment?.kind === 'words') {
          chunkWords = timingsFromWordAlignment(script, result.alignment.data, range, offset);
        }
        const coverage = chunkWords ? chunkWords.filter((w) => Number.isFinite(w.start)).length / chunkWords.length : 0;
        if (!chunkWords || coverage < 0.6) {
          chunkWords = null;
          if (this.alignment.isAvailable()) {
            try {
              const tokens = await this.alignment.forcedAlign(result.audio, result.format, script.spokenText.slice(chunk.start, chunk.end), input.signal);
              chunkWords = timingsFromWordAlignment(script, tokens, range, offset);
              chunkSource = 'FORCED_ALIGNMENT';
            } catch (e) {
              this.logger.warn(`Forced alignment failed, estimating timings: ${(e as Error).message}`);
            }
          }
          if (!chunkWords) {
            chunkWords = estimateTimings(script, range, duration, offset);
            chunkSource = 'ESTIMATED';
          }
        }
        if (RANK[chunkSource] > RANK[source]) source = chunkSource;
        words.push(...chunkWords);
        offset += duration;
        await input.onProgress?.((chunk.index + 1) / chunks.length);
      }

      const audioPath = join(workDir, 'final.mp3');
      await this.ffmpeg.concatAudio(files, audioPath);
      const durationSec = await this.ffmpeg.durationOf(audioPath);
      return {
        audioPath,
        workDir,
        durationSec,
        words: finalizeTimings(words, durationSec),
        alignmentSource: source,
        script,
        billableChars: script.billableChars,
        requestIds,
      };
    } catch (e) {
      await fs.rm(workDir, { recursive: true, force: true });
      throw e;
    }
  }
}
