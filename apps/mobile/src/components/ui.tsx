import { ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import Slider from '@react-native-community/slider';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { colors, fonts, gradients, radius, space, type } from '../theme';
import { useT } from '../i18n';

export type IconName = keyof typeof Ionicons.glyphMap;

const haptic = () => {
  if (Platform.OS !== 'web') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
};

export function Screen({ children, scroll = true, padded = true, edges = ['top'] as ('top' | 'bottom')[], style }: { children: ReactNode; scroll?: boolean; padded?: boolean; edges?: ('top' | 'bottom')[]; style?: StyleProp<ViewStyle> }) {
  const content = <View style={[padded && { paddingHorizontal: space(5) }, { paddingBottom: space(10) }, style]}>{children}</View>;
  return (
    <SafeAreaView style={styles.screen} edges={edges}>
      {scroll ? (
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="automatic">
          {content}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, padded && { paddingHorizontal: space(5) }, style]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Txt({ children, variant = 'body', style, numberOfLines, color, onPress }: { children: ReactNode; variant?: keyof typeof type; style?: StyleProp<TextStyle>; numberOfLines?: number; color?: string; onPress?: () => void }) {
  return (
    <Text style={[type[variant], color ? { color } : null, style]} numberOfLines={numberOfLines} onPress={onPress} accessibilityRole={onPress ? 'link' : undefined}>
      {children}
    </Text>
  );
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  style,
  small,
  accessibilityLabel,
}: {
  title: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
  accessibilityLabel?: string;
}) {
  const isDisabled = disabled || loading;
  const textColor = variant === 'primary' ? '#fff' : variant === 'danger' ? '#FCA5A5' : colors.text;
  const inner = (
    <View style={[styles.btnInner, small && { paddingVertical: 9, paddingHorizontal: 14 }]}>
      {loading ? <ActivityIndicator color={textColor} size="small" /> : icon ? <Ionicons name={icon} size={small ? 16 : 18} color={textColor} /> : null}
      <Text style={[styles.btnText, { color: textColor }, small && { fontSize: 14 }]}>{title}</Text>
    </View>
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      disabled={isDisabled}
      onPress={() => {
        haptic();
        onPress?.();
      }}
      style={({ pressed }) => [{ opacity: isDisabled ? 0.45 : pressed ? 0.85 : 1, borderRadius: radius.md, overflow: 'hidden' }, style]}
    >
      {variant === 'primary' ? (
        <LinearGradient colors={gradients.violet} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
          {inner}
        </LinearGradient>
      ) : (
        <View style={[variant === 'secondary' && styles.btnSecondary, variant === 'danger' && styles.btnDanger]}>{inner}</View>
      )}
    </Pressable>
  );
}

export function IconButton({ icon, onPress, label, size = 22, color = colors.text, style, active }: { icon: IconName; onPress?: () => void; label: string; size?: number; color?: string; style?: StyleProp<ViewStyle>; active?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPress={() => {
        haptic();
        onPress?.();
      }}
      style={({ pressed }) => [styles.iconBtn, active && { backgroundColor: colors.violetSoft, borderColor: '#3B2A66' }, { opacity: pressed ? 0.7 : 1 }, style]}
    >
      <Ionicons name={icon} size={size} color={active ? colors.violetBright : color} />
    </Pressable>
  );
}

export function Card({ children, style, onPress, gradient }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; gradient?: boolean }) {
  const body = gradient ? (
    <LinearGradient colors={gradients.card} style={[styles.card, style]}>
      {children}
    </LinearGradient>
  ) : (
    <View style={[styles.card, style]}>{children}</View>
  );
  if (!onPress) return body;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
      {body}
    </Pressable>
  );
}

export function Header({ title, subtitle, back = true, right }: { title: string; subtitle?: string; back?: boolean; right?: ReactNode }) {
  const router = useRouter();
  const t = useT();
  return (
    <View style={styles.header}>
      {back ? <IconButton icon="chevron-back" label={t('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} /> : null}
      <View style={{ flex: 1 }}>
        <Txt variant="title" numberOfLines={1}>
          {title}
        </Txt>
        {subtitle ? <Txt variant="label">{subtitle}</Txt> : null}
      </View>
      {right}
    </View>
  );
}

export function Chip({ label, selected, onPress, icon, locked }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName; locked?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={() => {
        haptic();
        onPress?.();
      }}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      {icon ? <Ionicons name={icon} size={14} color={selected ? colors.violetBright : colors.muted} /> : null}
      <Text style={[styles.chipText, selected && { color: colors.text }]}>{label}</Text>
      {locked ? <Ionicons name="lock-closed" size={12} color={colors.faint} /> : null}
    </Pressable>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={styles.segmented} accessibilityRole="tablist">
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="tab"
          accessibilityState={{ selected: o.value === value }}
          onPress={() => {
            haptic();
            onChange(o.value);
          }}
          style={[styles.segment, o.value === value && styles.segmentActive]}
        >
          <Text style={[styles.segmentText, o.value === value && { color: colors.text }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function SliderRow({
  label,
  value,
  min,
  max,
  step = 0.01,
  onChange,
  format = (v) => v.toFixed(2),
  disabled,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <View style={{ marginVertical: space(2), opacity: disabled ? 0.45 : 1 }}>
      <View style={styles.rowBetween}>
        <Txt variant="label">{label}</Txt>
        <Txt variant="label" color={colors.text}>
          {format(value)}
        </Txt>
      </View>
      <Slider
        accessibilityLabel={label}
        disabled={disabled}
        value={value}
        minimumValue={min}
        maximumValue={max}
        step={step}
        onSlidingComplete={onChange}
        minimumTrackTintColor={colors.violet}
        maximumTrackTintColor={colors.line}
        thumbTintColor={colors.text}
        style={{ height: 36 }}
      />
      {hint ? <Txt variant="caption">{hint}</Txt> : null}
    </View>
  );
}

export function SwitchRow({ label, value, onChange, hint, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean }) {
  return (
    <View style={[styles.rowBetween, { paddingVertical: space(2.5), opacity: disabled ? 0.5 : 1 }]}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Txt>{label}</Txt>
        {hint ? <Txt variant="caption">{hint}</Txt> : null}
      </View>
      <Switch accessibilityLabel={label} disabled={disabled} value={value} onValueChange={onChange} trackColor={{ true: colors.violet, false: colors.surface3 }} thumbColor="#fff" />
    </View>
  );
}

export function ProgressBar({ value, height = 8, color = colors.violet }: { value: number; height?: number; color?: string }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={{ height, borderRadius: height, backgroundColor: colors.surface3, overflow: 'hidden' }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }}>
      <View style={{ width: `${pct * 100}%`, height: '100%', backgroundColor: color, borderRadius: height }} />
    </View>
  );
}

export function TextField({ label, error, hint, secure, style, ...props }: TextInputProps & { label?: string; error?: string; hint?: string; secure?: boolean }) {
  const [hidden, setHidden] = useState(!!secure);
  const t = useT();
  return (
    <View style={{ marginBottom: space(3.5) }}>
      {label ? <Txt variant="label" style={{ marginBottom: 6 }}>{label}</Txt> : null}
      <View style={[styles.input, error ? { borderColor: colors.danger } : null]}>
        <TextInput
          placeholderTextColor={colors.faint}
          secureTextEntry={hidden}
          accessibilityLabel={label}
          autoCapitalize="none"
          {...props}
          style={[styles.inputText, style]}
        />
        {secure ? <IconButton icon={hidden ? 'eye-outline' : 'eye-off-outline'} label={t('common.showPassword')} size={18} style={{ borderWidth: 0, backgroundColor: 'transparent' }} onPress={() => setHidden(!hidden)} /> : null}
      </View>
      {error ? <Txt variant="caption" color={colors.danger} style={{ marginTop: 4 }}>{error}</Txt> : hint ? <Txt variant="caption" style={{ marginTop: 4 }}>{hint}</Txt> : null}
    </View>
  );
}

export function Banner({ text, tone = 'info', action, onAction, icon }: { text: string; tone?: 'info' | 'warning' | 'danger' | 'success'; action?: string; onAction?: () => void; icon?: IconName }) {
  const c = { info: colors.violetBright, warning: colors.warning, danger: colors.danger, success: colors.success }[tone];
  return (
    <View style={[styles.banner, { borderColor: `${c}55`, backgroundColor: `${c}1A` }]} accessibilityRole="alert">
      <Ionicons name={icon ?? (tone === 'success' ? 'checkmark-circle' : tone === 'info' ? 'information-circle' : 'warning')} size={18} color={c} />
      <Txt style={{ flex: 1, fontSize: 13, lineHeight: 18 }}>{text}</Txt>
      {action ? (
        <Pressable onPress={onAction} accessibilityRole="button">
          <Text style={{ color: c, fontFamily: fonts.semibold }}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function EmptyState({ icon, title, body, action, onAction }: { icon: IconName; title: string; body?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: space(10), gap: space(2) }}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={28} color={colors.violetBright} />
      </View>
      <Txt variant="heading">{title}</Txt>
      {body ? <Txt variant="label" style={{ textAlign: 'center', maxWidth: 280 }}>{body}</Txt> : null}
      {action ? <Button title={action} onPress={onAction} small style={{ marginTop: space(2) }} /> : null}
    </View>
  );
}

export function Badge({ label, tone = 'default' }: { label: string; tone?: 'default' | 'violet' | 'success' | 'warning' | 'danger' }) {
  const c = { default: colors.silver, violet: colors.violetBright, success: colors.success, warning: colors.warning, danger: colors.danger }[tone];
  return (
    <View style={[styles.badge, { borderColor: `${c}44`, backgroundColor: `${c}14` }]}>
      <Text style={{ color: c, fontFamily: fonts.semibold, fontSize: 11 }}>{label}</Text>
    </View>
  );
}

export function ListItem({ icon, title, subtitle, onPress, right, danger }: { icon?: IconName; title: string; subtitle?: string; onPress?: () => void; right?: ReactNode; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.listItem, pressed && { backgroundColor: colors.surface2 }]}>
      {icon ? <Ionicons name={icon} size={20} color={danger ? colors.danger : colors.silver} /> : null}
      <View style={{ flex: 1 }}>
        <Txt color={danger ? colors.danger : undefined}>{title}</Txt>
        {subtitle ? <Txt variant="caption">{subtitle}</Txt> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.faint} /> : null)}
    </Pressable>
  );
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <View style={{ marginTop: space(6) }}>
      <View style={[styles.rowBetween, { marginBottom: space(2.5) }]}>
        <Txt variant="overline">{title}</Txt>
        {right}
      </View>
      {children}
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={{ padding: space(10), alignItems: 'center', gap: 10 }}>
      <ActivityIndicator color={colors.violetBright} />
      {label ? <Txt variant="label">{label}</Txt> : null}
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(3) },
  btnInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 15, paddingHorizontal: 20 },
  btnText: { fontFamily: fonts.semibold, fontSize: 16 },
  btnSecondary: { backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md },
  btnDanger: { backgroundColor: 'rgba(239,68,68,0.08)', borderWidth: 1, borderColor: '#5B2323', borderRadius: radius.md },
  iconBtn: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.lineSoft, padding: space(4) },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line },
  chipSelected: { backgroundColor: colors.violetSoft, borderColor: '#4C2F94' },
  chipText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13 },
  segmented: { flexDirection: 'row', backgroundColor: colors.surface2, borderRadius: radius.md, padding: 4, borderWidth: 1, borderColor: colors.line },
  segment: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: 10 },
  segmentActive: { backgroundColor: colors.surface3 },
  segmentText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 13 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  input: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface2, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14 },
  inputText: { flex: 1, color: colors.text, fontFamily: fonts.regular, fontSize: 16, paddingVertical: 14 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: radius.md, padding: 12, marginVertical: space(2) },
  emptyIcon: { width: 64, height: 64, borderRadius: 20, backgroundColor: colors.violetSoft, alignItems: 'center', justifyContent: 'center' },
  badge: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
});
