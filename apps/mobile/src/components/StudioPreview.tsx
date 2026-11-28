import { useEffect, useRef } from 'react';
import { PanResponder, Pressable, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Ionicons } from '@expo/vector-icons';
import { formatDuration } from '@vox/shared';
import { Txt } from './ui';
import { VideoCanvas, VideoCanvasHandle } from './VideoCanvas';
import { usePlaybackClock } from '../hooks/usePlaybackClock';
import type { useStudio } from '../hooks/useStudio';
import { colors, space } from '../theme';
import { useT } from '../i18n';

type Studio = ReturnType<typeof useStudio>;

/**
 * Real-time preview: plays the voice-over (and music) while the canvas renders the background
 * and karaoke captions at the current playback time. Supports pause, seek, and (optionally)
 * dragging on the frame to reframe the background.
 */
export function StudioPreview({ studio, width, onPan }: { studio: Studio; width: number; onPan?: (dx: number, dy: number, done: boolean) => void }) {
  const c = studio.composition!;
  const voice = useAudioPlayer(studio.job.data?.audioUrl ? { uri: studio.job.data.audioUrl } : null, { updateInterval: 100 });
  const vs = useAudioPlayerStatus(voice);
  const music = useAudioPlayer(studio.assets.musicUrl ? { uri: studio.assets.musicUrl } : null);
  const voiceTime = usePlaybackClock(voice, vs.playing, vs.currentTime);
  const time = voiceTime + c.voice.delaySec;
  const canvas = useRef<VideoCanvasHandle>(null);
  const t = useT();

  useEffect(() => {
    music.volume = c.music?.volume ?? 0;
  }, [music, c.music?.volume]);
  useEffect(() => {
    voice.volume = Math.min(1, c.voice.volume);
  }, [voice, c.voice.volume]);
  useEffect(() => {
    canvas.current?.syncVideo(time, vs.playing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vs.playing]);
  useEffect(() => {
    if (vs.didJustFinish) {
      music.pause();
      canvas.current?.syncVideo(time, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vs.didJustFinish]);

  const toggle = () => {
    if (vs.playing) {
      voice.pause();
      music.pause();
      return;
    }
    const start = vs.didJustFinish || (studio.voiceDuration && vs.currentTime >= studio.voiceDuration - 0.05) ? 0 : vs.currentTime;
    if (start === 0) void voice.seekTo(0);
    if (studio.assets.musicUrl && c.music) {
      void music.seekTo(c.music.startAt + start + c.voice.delaySec);
      music.play();
    }
    voice.play();
  };

  const seek = (v: number) => {
    const target = Math.max(0, v - c.voice.delaySec);
    void voice.seekTo(target);
    if (c.music) void music.seekTo(c.music.startAt + v);
    canvas.current?.syncVideo(v, vs.playing);
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !!onPanRef.current,
      onMoveShouldSetPanResponder: (_e, g) => !!onPanRef.current && (Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4),
      onPanResponderMove: (_e, g) => onPanRef.current?.(g.dx, g.dy, false),
      onPanResponderRelease: (_e, g) => onPanRef.current?.(g.dx, g.dy, true),
    }),
  ).current;
  const onPanRef = useRef(onPan);
  onPanRef.current = onPan;

  return (
    <View style={{ gap: space(3) }}>
      <View {...(onPan ? pan.panHandlers : {})}>
        <VideoCanvas
          ref={canvas}
          composition={c}
          style={studio.style}
          words={studio.words}
          assets={studio.assets}
          width={width}
          time={time}
          duration={studio.totalDuration}
          watermark={studio.plan?.watermark}
        />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
        <Pressable
          onPress={toggle}
          accessibilityRole="button"
          accessibilityLabel={vs.playing ? t('common.pause') : t('common.play')}
          style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: colors.violet, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name={vs.playing ? 'pause' : 'play'} size={22} color="#fff" style={{ marginLeft: vs.playing ? 0 : 2 }} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Slider
            accessibilityLabel={t('common.timelinePosition')}
            value={time}
            minimumValue={0}
            maximumValue={Math.max(0.1, studio.totalDuration)}
            onSlidingComplete={seek}
            minimumTrackTintColor={colors.violetBright}
            maximumTrackTintColor={colors.line}
            thumbTintColor={colors.text}
          />
        </View>
        <Txt variant="caption" style={{ width: 76, textAlign: 'right' }}>
          {formatDuration(time)} / {formatDuration(studio.totalDuration)}
        </Txt>
      </View>
    </View>
  );
}
