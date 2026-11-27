import { useState } from 'react';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { api } from '../lib/api';
import { showError } from '../lib/errors';

/** Plays voice samples (generated once on the server with a standard text, then cached). */
export function useSamplePlayer() {
  const player = useAudioPlayer(null, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const [current, setCurrent] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);

  async function toggle(voiceId: string) {
    if (current === voiceId && status.playing) {
      player.pause();
      return;
    }
    setLoading(voiceId);
    try {
      const { url } = await api<{ url: string; text: string }>(`/voices/${voiceId}/sample`);
      player.replace({ uri: url });
      player.play();
      setCurrent(voiceId);
    } catch (e) {
      showError(e);
    } finally {
      setLoading(null);
    }
  }

  return { toggle, playingId: status.playing ? current : null, loadingId: loading };
}
