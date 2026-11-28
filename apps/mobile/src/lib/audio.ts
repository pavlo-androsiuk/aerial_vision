import { setAudioModeAsync } from 'expo-audio';

/**
 * App-wide audio session. Without `playsInSilentMode`, iOS mutes all playback (voice samples,
 * previews, finished voice-overs, video preview) whenever the ring/silent switch is on – users
 * would hear nothing. `doNotMix` pauses other apps' music while a voice-over is played back, so
 * the user hears the voice clearly. Recording is never used.
 */
export async function configureAudioSession(): Promise<void> {
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'doNotMix',
      allowsRecording: false,
      shouldPlayInBackground: false,
      shouldRouteThroughEarpiece: false,
    });
  } catch {
    // Not fatal: playback still works, only silent-mode behaviour falls back to the OS default.
  }
}
