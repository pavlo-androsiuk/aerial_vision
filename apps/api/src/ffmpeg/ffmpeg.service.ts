import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { ENV } from '../config/config.module';
import { Env } from '../config/env';

export interface ProbeResult {
  formatName: string;
  durationSec: number | null;
  sizeBytes: number;
  video?: { codec: string; width: number; height: number; fps: number | null; rotation: number };
  audio?: { codec: string; sampleRate: number; channels: number };
  isImage: boolean;
}

export class FfmpegError extends Error {
  constructor(
    message: string,
    readonly stderr: string,
  ) {
    super(message);
    this.name = 'FfmpegError';
  }
}

const IMAGE_CODECS = new Set(['mjpeg', 'png', 'webp', 'bmp', 'gif', 'tiff']);

/** Thin, safe wrapper around ffmpeg/ffprobe (arguments are passed as an array – no shell). */
@Injectable()
export class FfmpegService {
  private readonly logger = new Logger(FfmpegService.name);
  constructor(@Inject(ENV) private readonly env: Env) {}

  run(
    args: string[],
    opts: { durationSec?: number; onProgress?: (fraction: number) => void; signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const full = ['-hide_banner', '-nostdin', '-y', ...(opts.onProgress ? ['-progress', 'pipe:1', '-nostats'] : []), ...args];
      const child = spawn(this.env.FFMPEG_PATH, full, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      let buf = '';
      const timer = opts.timeoutMs ? setTimeout(() => child.kill('SIGKILL'), opts.timeoutMs) : undefined;
      const onAbort = () => child.kill('SIGKILL');
      opts.signal?.addEventListener('abort', onAbort);
      child.stderr.on('data', (d: Buffer) => {
        stderr += d.toString();
        if (stderr.length > 20000) stderr = stderr.slice(-20000);
      });
      child.stdout.on('data', (d: Buffer) => {
        if (!opts.onProgress || !opts.durationSec) return;
        buf += d.toString();
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        for (const line of lines) {
          const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
          if (m) opts.onProgress(Math.min(1, Number(m[1]) / 1e6 / opts.durationSec));
        }
      });
      child.on('error', (e) => reject(new FfmpegError(`ffmpeg failed to start: ${e.message}`, stderr)));
      child.on('close', (code) => {
        if (timer) clearTimeout(timer);
        opts.signal?.removeEventListener('abort', onAbort);
        if (code === 0) resolve();
        else {
          const tail = stderr.trim().split('\n').slice(-6).join('\n');
          reject(new FfmpegError(`ffmpeg exited with code ${code}: ${tail}`, stderr));
        }
      });
    });
  }

  probe(file: string): Promise<ProbeResult> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.env.FFPROBE_PATH, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
      let out = '';
      let err = '';
      child.stdout.on('data', (d: Buffer) => (out += d.toString()));
      child.stderr.on('data', (d: Buffer) => (err += d.toString()));
      child.on('error', (e) => reject(new FfmpegError(`ffprobe failed to start: ${e.message}`, err)));
      child.on('close', (code) => {
        if (code !== 0) return reject(new FfmpegError(`Unsupported or corrupted media file`, err));
        try {
          const j = JSON.parse(out);
          const v = (j.streams ?? []).find((s: { codec_type: string }) => s.codec_type === 'video');
          const a = (j.streams ?? []).find((s: { codec_type: string }) => s.codec_type === 'audio');
          const fmt = j.format ?? {};
          const rot = Number(v?.tags?.rotate ?? v?.side_data_list?.find((s: { rotation?: number }) => s.rotation !== undefined)?.rotation ?? 0);
          const isImage = !!v && (IMAGE_CODECS.has(v.codec_name) && (!fmt.duration || Number(fmt.duration) < 0.05 || /image2|png_pipe|jpeg_pipe|webp_pipe/.test(fmt.format_name ?? '')));
          const duration = Number(fmt.duration ?? v?.duration ?? a?.duration);
          resolve({
            formatName: String(fmt.format_name ?? ''),
            durationSec: Number.isFinite(duration) && !isImage ? duration : null,
            sizeBytes: Number(fmt.size ?? 0),
            video: v
              ? {
                  codec: v.codec_name,
                  width: Math.abs(rot) === 90 || Math.abs(rot) === 270 ? v.height : v.width,
                  height: Math.abs(rot) === 90 || Math.abs(rot) === 270 ? v.width : v.height,
                  fps: parseRate(v.avg_frame_rate) ?? parseRate(v.r_frame_rate),
                  rotation: rot,
                }
              : undefined,
            audio: a ? { codec: a.codec_name, sampleRate: Number(a.sample_rate), channels: Number(a.channels) } : undefined,
            isImage,
          });
        } catch (e) {
          reject(new FfmpegError(`Could not parse ffprobe output: ${(e as Error).message}`, err));
        }
      });
    });
  }

  async durationOf(file: string): Promise<number> {
    const p = await this.probe(file);
    if (!p.durationSec) throw new FfmpegError('Audio has no duration', '');
    return p.durationSec;
  }

  /** Joins audio chunks into one MP3 (re-encoded so the timeline is sample-accurate). */
  async concatAudio(inputs: string[], output: string): Promise<void> {
    if (inputs.length === 1) {
      await this.run(['-i', inputs[0]!, '-ar', '44100', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '128k', output]);
      return;
    }
    const args: string[] = [];
    inputs.forEach((f) => args.push('-i', f));
    const filter = inputs.map((_, i) => `[${i}:a]aresample=44100,aformat=channel_layouts=mono[a${i}]`).join(';') +
      ';' + inputs.map((_, i) => `[a${i}]`).join('') + `concat=n=${inputs.length}:v=0:a=1[out]`;
    args.push('-filter_complex', filter, '-map', '[out]', '-c:a', 'libmp3lame', '-b:a', '128k', output);
    await this.run(args);
  }

  async imageThumbnail(input: string, output: string, width = 480): Promise<void> {
    await this.run(['-i', input, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '4', output]);
  }

  async videoThumbnail(input: string, output: string, atSec: number, width = 480): Promise<void> {
    await this.run(['-ss', String(Math.max(0, atSec)), '-i', input, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '4', output]);
  }
}

function parseRate(rate?: string): number | null {
  if (!rate || rate === '0/0') return null;
  const [n, d] = rate.split('/').map(Number);
  if (!n || !d) return null;
  return Math.round((n / d) * 100) / 100;
}

@Global()
@Module({ providers: [FfmpegService], exports: [FfmpegService] })
export class FfmpegModule {}
