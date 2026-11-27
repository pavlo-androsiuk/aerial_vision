import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useAuth } from '../stores/auth';
import { useSettings } from '../stores/settings';
import { colors, fonts, gradients } from '../theme';

/** Splash screen: animated wordmark + sound-wave, then routes to onboarding, sign-in or home. */
export default function Splash() {
  const status = useAuth((s) => s.status);
  const onboardingDone = useSettings((s) => s.onboardingDone);
  const [done, setDone] = useState(false);
  const opacity = useSharedValue(0);
  const lift = useSharedValue(12);

  useEffect(() => {
    opacity.value = withTiming(1, { duration: 450 });
    lift.value = withTiming(0, { duration: 600, easing: Easing.out(Easing.cubic) });
    const t = setTimeout(() => setDone(true), 1300);
    return () => clearTimeout(t);
  }, [opacity, lift]);

  const titleStyle = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateY: lift.value }] }));

  if (done) {
    if (!onboardingDone) return <Redirect href="/onboarding" />;
    return <Redirect href={status === 'signedIn' ? '/(tabs)' : '/(auth)/sign-in'} />;
  }

  return (
    <LinearGradient colors={gradients.hero} style={styles.root}>
      <Wave />
      <Animated.View style={[{ alignItems: 'center' }, titleStyle]}>
        <Text style={styles.word} accessibilityRole="header">
          VOX <Text style={{ color: colors.violetBright }}>STUDIO</Text>
        </Text>
        <Text style={styles.sub}>AI VOICE · CAPTIONS · VIDEO</Text>
      </Animated.View>
    </LinearGradient>
  );
}

function Wave() {
  return (
    <View style={styles.wave} accessibilityElementsHidden>
      {[0.45, 0.8, 1, 0.65, 0.9, 0.5, 0.7].map((h, i) => (
        <Bar key={i} height={h} delay={i * 90} />
      ))}
    </View>
  );
}

function Bar({ height, delay }: { height: number; delay: number }) {
  const s = useSharedValue(0.3);
  useEffect(() => {
    s.value = withDelay(delay, withRepeat(withSequence(withTiming(1, { duration: 380 }), withTiming(0.35, { duration: 380 })), -1, true));
  }, [s, delay]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: s.value * height }] }));
  return <Animated.View style={[styles.bar, style]} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 28 },
  word: { fontFamily: fonts.heavy, fontSize: 36, letterSpacing: 8, color: colors.text },
  sub: { marginTop: 10, fontFamily: fonts.medium, fontSize: 11, letterSpacing: 4, color: colors.muted },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 64 },
  bar: { width: 6, height: 64, borderRadius: 3, backgroundColor: colors.violetBright },
});
