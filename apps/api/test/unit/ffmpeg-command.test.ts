import { defaultComposition, videoCompositionSchema } from '@vox/shared';
import { buildRenderArgs, escapeFilterValue, RenderSpec } from '../../src/render/ffmpeg-command';

const base = (over: Partial<RenderSpec> = {}): RenderSpec => ({
  width: 1080,
  height: 1920,
  fps: 30,
  durationSec: 10.5,
  composition: defaultComposition(),
  background: { type: 'color', color: '#101014' },
  voicePath: '/tmp/v.mp3',
  voiceDurationSec: 9.9,
  assPath: '/tmp/work/captions.ass',
  fontsDir: '/tmp/fonts',
  outputPath: '/tmp/out.mp4',
  ...over,
});

const graph = (args: string[]) => args[args.indexOf('-filter_complex') + 1]!;

describe('buildRenderArgs', () => {
  it('renders a colour background with captions, H.264/AAC, faststart and exact duration', () => {
    const args = buildRenderArgs(base());
    expect(args).toEqual(expect.arrayContaining(['-c:v', 'libx264', '-c:a', 'aac', '-movflags', '+faststart', '-r', '30', '-t', '10.5']));
    expect(args.join(' ')).toContain('color=c=0x101014:s=1080x1920:r=30:d=10.5');
    const g = graph(args);
    expect(g).toContain("subtitles=filename='/tmp/work/captions.ass':fontsdir='/tmp/fonts'");
    expect(g).toContain('fade=t=in:st=0:d=0.4');
    expect(g).toContain('fade=t=out:st=10:d=0.5');
    expect(g).toContain('apad=whole_dur=10.5');
    expect(g.endsWith('[voice]alimiter=limit=0.95[aout]')).toBe(true);
  });

  it('uses zoompan for image backgrounds with zoom, offsets and Ken Burns animation', () => {
    const c = videoCompositionSchema.parse({ background: { type: 'image', zoom: 1.5, offsetX: 0.5, animation: 'zoom-in' } });
    const g = graph(buildRenderArgs(base({ composition: c, background: { type: 'image', path: '/tmp/bg.jpg', width: 4000, height: 3000 } })));
    expect(g).toContain('scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840');
    expect(g).toMatch(/zoompan=z='1\.5\+0\.27\*on\/315'/);
    expect(g).toContain('(iw-iw/zoom)/2*(1+0.5)');
    expect(g).toContain('d=315:s=1080x1920:fps=30');
  });

  it('applies the user crop rectangle before scaling', () => {
    const c = videoCompositionSchema.parse({ background: { type: 'image', crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.6 } } });
    const g = graph(buildRenderArgs(base({ composition: c, background: { type: 'image', path: '/tmp/bg.jpg', width: 1000, height: 1000 } })));
    expect(g).toContain('crop=iw*0.5:ih*0.6:iw*0.1:ih*0.2');
  });

  it('loops short video backgrounds and trims the start', () => {
    const c = videoCompositionSchema.parse({ background: { type: 'video', trimStart: 2, animation: 'pan-left' } });
    const args = buildRenderArgs(base({ composition: c, background: { type: 'video', path: '/tmp/bg.mp4', width: 1920, height: 1080, durationSec: 5 } }));
    const s = args.join(' ');
    expect(s).toContain('-stream_loop -1 -ss 2 -i /tmp/bg.mp4');
    expect(graph(args)).toContain("crop=1080:1920:'(iw-1080)*(1-t/10.5)'");
  });

  it('does not loop a video that is long enough', () => {
    const c = videoCompositionSchema.parse({ background: { type: 'video' } });
    const args = buildRenderArgs(base({ composition: c, background: { type: 'video', path: '/tmp/bg.mp4', width: 1080, height: 1920, durationSec: 60 } }));
    expect(args.slice(0, 4)).not.toContain('-stream_loop');
  });

  it('mixes background music with fades and voice ducking', () => {
    const c = videoCompositionSchema.parse({ music: { mediaId: 'm1', volume: 0.2, fadeInSec: 1, fadeOutSec: 2, ducking: true } });
    const args = buildRenderArgs(base({ composition: c, musicPath: '/tmp/music.mp3' }));
    const g = graph(args);
    expect(args.join(' ')).toContain('-stream_loop -1 -i /tmp/music.mp3');
    expect(g).toContain('volume=0.2,afade=t=in:st=0:d=1,afade=t=out:st=8.5:d=2');
    expect(g).toContain('sidechaincompress');
    expect(g).toContain('[voiceA][ducked]amix=inputs=2');
  });

  it('overlays the logo with opacity and visibility window', () => {
    const c = videoCompositionSchema.parse({ logo: { mediaId: 'l1', position: 'bottom-left', scale: 0.2, opacity: 0.5, showFrom: 1, showUntil: 5 } });
    const g = graph(buildRenderArgs(base({ composition: c, logoPath: '/tmp/logo.png' })));
    expect(g).toContain('scale=216:-1,format=rgba,colorchannelmixer=aa=0.5[logo]');
    expect(g).toContain("overlay=x=43:y=H-h-43:enable='between(t,1,5)'");
  });

  it('adds a watermark for free plans and escapes filter values', () => {
    const g = graph(buildRenderArgs(base({ watermark: { text: 'Made with VOX: STUDIO', fontFile: '/fonts/M.ttf' } })));
    expect(g).toContain("text='Made with VOX\\: STUDIO'");
    expect(escapeFilterValue("a:b,c'd")).toBe("a\\:b\\,c\\'d");
  });

  it('omits subtitles when captions are disabled', () => {
    expect(graph(buildRenderArgs(base({ assPath: null })))).not.toContain('subtitles=');
  });
});
