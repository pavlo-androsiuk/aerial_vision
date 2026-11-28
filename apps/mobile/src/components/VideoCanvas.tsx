import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ASPECT_RATIO_DIMENSIONS, CaptionStyle, VideoComposition, WordTiming } from '@vox/shared';
import { CaptionOverlay } from './CaptionOverlay';
import { colors, fonts } from '../theme';
import { useT } from '../i18n';

export interface CanvasAssets {
  background?: { kind: 'IMAGE' | 'VIDEO'; url: string; durationSec?: number | null; posterUrl?: string | null } | null;
  logoUrl?: string | null;
}

export interface VideoCanvasHandle {
  syncVideo: (t: number, playing: boolean) => void;
}

interface Props {
  composition: VideoComposition;
  style: CaptionStyle | null;
  words: WordTiming[];
  assets: CanvasAssets;
  width: number;
  time: number;
  duration: number;
  watermark?: boolean;
}

/**
 * Live preview of the video: background (colour / photo with zoom-pan-Ken Burns / looping video),
 * dimming, logo, watermark, fades and karaoke captions driven by the voice-over clock.
 * Geometry mirrors the FFmpeg renderer so the preview matches the exported MP4.
 */
export const VideoCanvas = forwardRef<VideoCanvasHandle, Props>(function VideoCanvas({ composition: c, style, words, assets, width, time, duration, watermark }, ref) {
  const t = useT();
  const dims = ASPECT_RATIO_DIMENSIONS[c.aspectRatio];
  const height = (width * dims.height) / dims.width;
  const bg = c.background;
  const videoUrl = assets.background?.kind === 'VIDEO' ? assets.background.url : null;
  const player = useVideoPlayer(videoUrl, (p) => {
    p.muted = true;
    p.loop = bg.loop;
  });
  const lastSync = useRef(0);
  const [videoPlaying, setVideoPlaying] = useState(false);

  useImperativeHandle(
    ref,
    () => ({
      syncVideo: (t: number, playing: boolean) => {
        if (!videoUrl) return;
        const d = assets.background?.durationSec ?? 0;
        let target = bg.trimStart + t;
        if (d > 0 && bg.loop) target = target % d;
        if (Math.abs(player.currentTime - target) > 0.3 || Date.now() - lastSync.current > 4000) {
          player.currentTime = target;
          lastSync.current = Date.now();
        }
        setVideoPlaying(playing);
        if (playing) player.play();
        else player.pause();
      },
    }),
    [player, videoUrl, bg.trimStart, bg.loop, assets.background?.durationSec],
  );

  useEffect(() => {
    if (videoUrl) player.currentTime = bg.trimStart;
  }, [videoUrl, bg.trimStart, player]);

  // Zoom / pan / Ken Burns (same parameters as the zoompan filter of the export)
  const progress = duration > 0 ? Math.min(1, Math.max(0, time / duration)) : 0;
  let zoom = bg.zoom;
  let offX = bg.offsetX;
  if (assets.background?.kind === 'IMAGE') {
    if (bg.animation === 'zoom-in') zoom = bg.zoom * (1 + 0.18 * progress);
    if (bg.animation === 'zoom-out') zoom = bg.zoom * (1.18 - 0.18 * progress);
  }
  if (bg.animation === 'pan-left' || bg.animation === 'pan-right') {
    zoom = Math.max(bg.zoom, 1.15);
    offX = bg.animation === 'pan-left' ? 1 - 2 * progress : -1 + 2 * progress;
  }
  const tx = (-offX * (zoom - 1) * width) / 2 / zoom;
  const ty = (-bg.offsetY * (zoom - 1) * height) / 2 / zoom;
  const fit = bg.fit === 'contain' ? 'contain' : 'cover';
  const transform = [{ scale: zoom }, { translateX: tx }, { translateY: ty }];

  const fadeIn = c.intro === 'fade-in' ? Math.max(0, 1 - time / 0.4) : 0;
  const fadeOut = c.outro === 'fade-out' && duration > 0 ? Math.max(0, Math.min(1, (time - (duration - 0.5)) / 0.5)) : 0;
  const logoVisible = !!assets.logoUrl && !!c.logo && time >= c.logo.showFrom && (c.logo.showUntil === null || time <= c.logo.showUntil);
  const shiftedWords = useMemo(
    () => (c.voice.delaySec ? words.map((w) => ({ ...w, start: w.start + c.voice.delaySec, end: w.end + c.voice.delaySec })) : words),
    [words, c.voice.delaySec],
  );

  return (
    <View style={[styles.frame, { width, height, backgroundColor: bg.color }]} accessibilityLabel={t('common.videoPreview')}>
      {assets.background?.kind === 'IMAGE' ? (
        <Image source={{ uri: assets.background.url }} style={[StyleSheet.absoluteFill, { transform }]} contentFit={fit} blurRadius={bg.blur > 0 ? bg.blur / 2 : 0} transition={150} />
      ) : null}
      {videoUrl ? (
        <View style={[StyleSheet.absoluteFill, { transform }]} pointerEvents="none" {...({ dataSet: { voxVideo: 'true' } } as object)}>
          <VideoView player={player} style={StyleSheet.absoluteFill} contentFit={fit} nativeControls={false} />
          {/* poster until playback starts (some platforms render black before the first decoded frame) */}
          {assets.background?.posterUrl && !videoPlaying ? <Image source={{ uri: assets.background.posterUrl }} style={[StyleSheet.absoluteFill, { zIndex: 2 }]} contentFit={fit} /> : null}
        </View>
      ) : null}
      {bg.dim > 0 ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${bg.dim})` }]} /> : null}
      {logoVisible ? (
        <Image
          source={{ uri: assets.logoUrl! }}
          contentFit="contain"
          style={{
            position: 'absolute',
            width: width * c.logo!.scale,
            height: width * c.logo!.scale,
            opacity: c.logo!.opacity,
            ...(c.logo!.position.startsWith('top') ? { top: width * 0.04 } : { bottom: width * 0.04 }),
            ...(c.logo!.position.endsWith('left') ? { left: width * 0.04 } : { right: width * 0.04 }),
          }}
        />
      ) : null}
      {c.captions.enabled && style && shiftedWords.length ? (
        <CaptionOverlay words={shiftedWords} style={style} exportWidth={dims.width} exportHeight={dims.height} viewWidth={width} time={time} />
      ) : null}
      {watermark ? <Text style={[styles.watermark, { fontSize: Math.max(8, width * 0.032) }]}>Made with VOX STUDIO AI</Text> : null}
      {fadeIn + fadeOut > 0 ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${Math.min(1, fadeIn + fadeOut)})` }]} /> : null}
    </View>
  );
});

// Web only: make expo-video's <video> element fill (and be clipped by) the preview frame.
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('vox-video-css')) {
  const el = document.createElement('style');
  el.id = 'vox-video-css';
  el.textContent = '[data-vox-video] video{position:absolute;inset:0;width:100%!important;height:100%!important;object-fit:cover}';
  document.head.appendChild(el);
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderRadius: 18, borderWidth: 1, borderColor: colors.line, alignSelf: 'center' },
  watermark: { position: 'absolute', right: 10, bottom: 8, color: 'rgba(255,255,255,0.72)', fontFamily: fonts.bold, textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 2 },
});
