import type { VideoComposition } from '@vox/shared';

/**
 * Pure builder of the FFmpeg command for a video export. Kept free of I/O so the exact
 * filter graph can be unit-tested.
 */

export interface RenderSpec {
  width: number;
  height: number;
  fps: number;
  /** Total output duration (voice delay + voice + padding). */
  durationSec: number;
  composition: VideoComposition;
  background:
    | { type: 'color'; color: string }
    | { type: 'image'; path: string; width: number; height: number }
    | { type: 'video'; path: string; width: number; height: number; durationSec: number };
  voicePath: string;
  voiceDurationSec: number;
  musicPath?: string | null;
  logoPath?: string | null;
  /** ASS subtitle file (null = captions disabled). */
  assPath?: string | null;
  fontsDir: string;
  watermark?: { text: string; fontFile: string } | null;
  outputPath: string;
}

/** Escape a value for use inside an FFmpeg filter option (filtergraph level escaping). */
export function escapeFilterValue(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/,/g, '\\,').replace(/\[/g, '\\[').replace(/\]/g, '\\]').replace(/;/g, '\\;');
}

const f = (n: number) => Number(n.toFixed(4)).toString();

export function buildRenderArgs(spec: RenderSpec): string[] {
  const { width: W, height: H, fps, durationSec: D, composition: c } = spec;
  const bg = c.background;
  const args: string[] = [];
  const filters: string[] = [];
  let input = 0;

  // ---------------------------------------------------------------- background
  let bgLabel: string;
  if (spec.background.type === 'color') {
    args.push('-f', 'lavfi', '-i', `color=c=${spec.background.color.replace('#', '0x')}:s=${W}x${H}:r=${fps}:d=${f(D)}`);
    bgLabel = `[${input}:v]`;
    filters.push(`${bgLabel}format=yuv420p,setsar=1[bg0]`);
    input++;
  } else if (spec.background.type === 'image') {
    // Single frame in; zoompan produces every output frame (static, Ken Burns or pan).
    args.push('-i', spec.background.path);
    const frames = Math.max(1, Math.ceil(D * fps));
    const chain: string[] = [];
    if (bg.crop) chain.push(`crop=iw*${f(bg.crop.width)}:ih*${f(bg.crop.height)}:iw*${f(bg.crop.x)}:ih*${f(bg.crop.y)}`);
    if (bg.fit === 'contain') {
      chain.push(`scale=${W * 2}:${H * 2}:force_original_aspect_ratio=decrease`, `pad=${W * 2}:${H * 2}:(ow-iw)/2:(oh-ih)/2:color=${c.background.color.replace('#', '0x')}`);
    } else {
      // oversample 2x for smooth sub-pixel zoom/pan
      chain.push(`scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase`, `crop=${W * 2}:${H * 2}`);
    }
    const z0 = bg.zoom;
    let zExpr = f(z0);
    let xExpr = `(iw-iw/zoom)/2*(1+${f(bg.offsetX)})`;
    let yExpr = `(ih-ih/zoom)/2*(1+${f(bg.offsetY)})`;
    switch (bg.animation) {
      case 'zoom-in':
        zExpr = `${f(z0)}+${f(z0 * 0.18)}*on/${frames}`;
        break;
      case 'zoom-out':
        zExpr = `${f(z0 * 1.18)}-${f(z0 * 0.18)}*on/${frames}`;
        break;
      case 'pan-left':
        zExpr = f(Math.max(z0, 1.15));
        xExpr = `(iw-iw/zoom)*(1-on/${frames})`;
        break;
      case 'pan-right':
        zExpr = f(Math.max(z0, 1.15));
        xExpr = `(iw-iw/zoom)*on/${frames}`;
        break;
      default:
        break;
    }
    chain.push(`zoompan=z='${zExpr}':x='${xExpr}':y='${yExpr}':d=${frames}:s=${W}x${H}:fps=${fps}`);
    filters.push(`[${input}:v]${chain.join(',')},setsar=1,format=yuv420p[bg0]`);
    input++;
  } else {
    // Video: optional trim + loop to cover the whole voice-over.
    const loop = bg.loop && spec.background.durationSec - bg.trimStart < D;
    if (loop) args.push('-stream_loop', '-1');
    if (bg.trimStart > 0) args.push('-ss', f(bg.trimStart));
    args.push('-i', spec.background.path);
    const chain: string[] = [];
    if (bg.crop) chain.push(`crop=iw*${f(bg.crop.width)}:ih*${f(bg.crop.height)}:iw*${f(bg.crop.x)}:ih*${f(bg.crop.y)}`);
    if (bg.fit === 'contain') {
      chain.push(`scale=${W}:${H}:force_original_aspect_ratio=decrease`, `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${c.background.color.replace('#', '0x')}`);
    } else {
      const zoom = bg.animation === 'pan-left' || bg.animation === 'pan-right' ? Math.max(bg.zoom, 1.15) : bg.zoom;
      const sw = even(W * zoom);
      const sh = even(H * zoom);
      chain.push(`scale=${sw}:${sh}:force_original_aspect_ratio=increase`);
      let x = `(iw-${W})/2*(1+${f(bg.offsetX)})`;
      if (bg.animation === 'pan-left') x = `(iw-${W})*(1-t/${f(D)})`;
      if (bg.animation === 'pan-right') x = `(iw-${W})*t/${f(D)}`;
      chain.push(`crop=${W}:${H}:'${x}':'(ih-${H})/2*(1+${f(bg.offsetY)})'`);
    }
    chain.push(`fps=${fps}`, 'setsar=1', 'format=yuv420p');
    filters.push(`[${input}:v]${chain.join(',')}[bg0]`);
    input++;
  }

  // ---------------------------------------------------------------- look (blur, dim, fades)
  let cur = '[bg0]';
  const look: string[] = [];
  if (bg.blur > 0) look.push(`gblur=sigma=${f(bg.blur)}`);
  if (bg.dim > 0) look.push(`drawbox=x=0:y=0:w=iw:h=ih:color=black@${f(bg.dim)}:t=fill`);
  if (look.length) {
    filters.push(`${cur}${look.join(',')}[bg1]`);
    cur = '[bg1]';
  }

  // ---------------------------------------------------------------- voice / music / logo inputs
  const voiceIdx = input++;
  args.push('-i', spec.voicePath);
  let musicIdx: number | null = null;
  if (spec.musicPath && c.music) {
    args.push('-stream_loop', '-1', '-i', spec.musicPath);
    musicIdx = input++;
  }
  let logoIdx: number | null = null;
  if (spec.logoPath && c.logo) {
    args.push('-i', spec.logoPath);
    logoIdx = input++;
  }

  if (logoIdx !== null && c.logo) {
    const lw = even(W * c.logo.scale);
    const margin = Math.round(Math.min(W, H) * 0.04);
    const pos = {
      'top-left': [`${margin}`, `${margin}`],
      'top-right': [`W-w-${margin}`, `${margin}`],
      'bottom-left': [`${margin}`, `H-h-${margin}`],
      'bottom-right': [`W-w-${margin}`, `H-h-${margin}`],
    }[c.logo.position];
    filters.push(`[${logoIdx}:v]scale=${lw}:-1,format=rgba,colorchannelmixer=aa=${f(c.logo.opacity)}[logo]`);
    const until = c.logo.showUntil ?? D;
    filters.push(`${cur}[logo]overlay=x=${pos![0]}:y=${pos![1]}:enable='between(t,${f(c.logo.showFrom)},${f(until)})'[v1]`);
    cur = '[v1]';
  }

  // ---------------------------------------------------------------- captions (libass)
  if (spec.assPath) {
    filters.push(`${cur}subtitles=filename='${escapeFilterValue(spec.assPath)}':fontsdir='${escapeFilterValue(spec.fontsDir)}'[v2]`);
    cur = '[v2]';
  }

  // ---------------------------------------------------------------- watermark (FREE plan)
  if (spec.watermark) {
    const size = Math.round(Math.min(W, H) * 0.032);
    const margin = Math.round(Math.min(W, H) * 0.035);
    filters.push(
      `${cur}drawtext=fontfile='${escapeFilterValue(spec.watermark.fontFile)}':text='${escapeFilterValue(spec.watermark.text)}':fontsize=${size}:fontcolor=white@0.72:shadowcolor=black@0.5:shadowx=2:shadowy=2:x=w-tw-${margin}:y=h-th-${margin}[v3]`,
    );
    cur = '[v3]';
  }

  // ---------------------------------------------------------------- intro / outro fades
  const fades: string[] = [];
  if (c.intro === 'fade-in') fades.push('fade=t=in:st=0:d=0.4');
  if (c.outro === 'fade-out') fades.push(`fade=t=out:st=${f(Math.max(0, D - 0.5))}:d=0.5`);
  fades.push(`trim=duration=${f(D)}`, 'setpts=PTS-STARTPTS');
  filters.push(`${cur}${fades.join(',')}[vout]`);

  // ---------------------------------------------------------------- audio
  const delayMs = Math.round(c.voice.delaySec * 1000);
  filters.push(
    `[${voiceIdx}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${delayMs}|${delayMs},volume=${f(c.voice.volume)},apad=whole_dur=${f(D)}[voice]`,
  );
  if (musicIdx !== null && c.music) {
    const m = c.music;
    const fadeOutStart = Math.max(0, D - m.fadeOutSec);
    filters.push(
      `[${musicIdx}:a]atrim=start=${f(m.startAt)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${f(m.volume)},` +
        `afade=t=in:st=0:d=${f(m.fadeInSec)},afade=t=out:st=${f(fadeOutStart)}:d=${f(Math.max(0.01, m.fadeOutSec))},atrim=duration=${f(D)}[music]`,
    );
    if (m.ducking) {
      filters.push('[voice]asplit=2[voiceA][voiceB]');
      filters.push('[music][voiceB]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=350:makeup=1[ducked]');
      filters.push('[voiceA][ducked]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]');
    } else {
      filters.push('[voice][music]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]');
    }
  } else {
    filters.push('[voice]alimiter=limit=0.95[aout]');
  }

  args.push(
    '-filter_complex',
    filters.join(';'),
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-profile:v',
    'high',
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(fps),
    '-g',
    String(fps * 2),
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-t',
    f(D),
    '-movflags',
    '+faststart',
    spec.outputPath,
  );
  return args;
}

function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2);
}
