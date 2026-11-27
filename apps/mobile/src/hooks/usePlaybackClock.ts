import { useEffect, useRef, useState } from 'react';
import type { AudioPlayer } from 'expo-audio';

/**
 * Smooth playback time for karaoke captions. expo-audio status updates arrive every ~100 ms;
 * while playing we read `player.currentTime` on every animation frame (throttled to ~30 fps of
 * React updates) so the active word changes exactly on its timestamp.
 */
export function usePlaybackClock(player: AudioPlayer | null, playing: boolean, fallbackTime: number): number {
  const [time, setTime] = useState(fallbackTime);
  const raf = useRef<number | null>(null);
  const last = useRef(0);

  useEffect(() => {
    if (!playing || !player) {
      setTime(fallbackTime);
      return;
    }
    const tick = (ts: number) => {
      if (ts - last.current > 32) {
        last.current = ts;
        try {
          setTime(player.currentTime);
        } catch {
          /* player released */
        }
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
    };
  }, [player, playing, fallbackTime]);

  return time;
}
