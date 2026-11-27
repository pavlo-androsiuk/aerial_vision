import { StyleProp, Text, View, ViewStyle } from 'react-native';
import { colors, fonts } from '../theme';

export function Brand({ style, size = 18 }: { style?: StyleProp<ViewStyle>; size?: number }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10 }, style]} accessibilityRole="header" accessibilityLabel="VOX STUDIO AI">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: size * 1.2 }}>
        {[0.5, 1, 0.7, 0.9].map((h, i) => (
          <View key={i} style={{ width: 3, height: size * 1.2 * h, borderRadius: 2, backgroundColor: i % 2 ? colors.violetBright : colors.silver }} />
        ))}
      </View>
      <Text style={{ fontFamily: fonts.heavy, fontSize: size, letterSpacing: size * 0.28, color: colors.text }}>
        VOX <Text style={{ color: colors.violetBright }}>STUDIO</Text> <Text style={{ color: colors.muted }}>AI</Text>
      </Text>
    </View>
  );
}
