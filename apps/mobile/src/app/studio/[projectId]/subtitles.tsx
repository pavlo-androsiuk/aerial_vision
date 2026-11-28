import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { applyWordEdits, ASPECT_RATIO_DIMENSIONS, CAPTION_ANIMATIONS, CAPTION_FONTS, CaptionStyle, CaptionStyleOverrides, DISPLAY_MODES, formatDuration, WordEdit } from '@vox/shared';
import { Badge, Chip, Header, IconButton, Loading, Section, Segmented, SliderRow, SwitchRow, Txt } from '../../../components/ui';
import { StudioPreview } from '../../../components/StudioPreview';
import { SaveIndicator } from '../../../components/SaveIndicator';
import { useStudio } from '../../../hooks/useStudio';
import { useT } from '../../../i18n';
import { captionFontFace, colors, radius, space } from '../../../theme';

const PALETTE = ['#FFFFFF', '#F5F5F7', '#C9C9D2', '#000000', '#FFD400', '#FFE600', '#B794FF', '#8B5CF6', '#22C55E', '#38BDF8', '#F43F5E', '#FB923C'];

export default function SubtitleEditor() {
  const t = useT();
  const router = useRouter();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const studio = useStudio(projectId);
  const { width, height } = useWindowDimensions();
  const [tab, setTab] = useState<'style' | 'customize' | 'words'>('style');
  const c = studio.composition;
  const style = studio.style;
  const words = useMemo(() => applyWordEdits(studio.words, c?.captions.edits), [studio.words, c?.captions.edits]);
  if (!c || !style) return <Loading />;
  const dims = ASPECT_RATIO_DIMENSIONS[c.aspectRatio];
  const previewW = Math.min(width - space(10), (height * 0.38 * dims.width) / dims.height);

  const override = (patch: CaptionStyleOverrides) => studio.update((x) => ({ ...x, captions: { ...x.captions, overrides: { ...x.captions.overrides, ...patch } } }));
  const setEdit = (edit: WordEdit) =>
    studio.update((x) => {
      const rest = x.captions.edits.filter((e) => e.i !== edit.i);
      const prev = x.captions.edits.find((e) => e.i === edit.i) ?? { i: edit.i };
      return { ...x, captions: { ...x.captions, edits: [...rest, { ...prev, ...edit }] } };
    });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space(5), paddingBottom: space(14) }} keyboardShouldPersistTaps="handled">
        <Header title={t('subs.title')} right={<SaveIndicator state={studio.saveState} />} />
        {studio.job.data?.status === 'COMPLETED' ? <StudioPreview studio={studio} width={previewW} /> : null}
        <SwitchRow label={t('subs.enabled')} value={c.captions.enabled} onChange={(enabled) => studio.update((x) => ({ ...x, captions: { ...x.captions, enabled } }))} />
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'style', label: t('subs.style') },
            { value: 'customize', label: t('subs.customize') },
            { value: 'words', label: t('subs.words') },
          ]}
        />

        {tab === 'style' ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: space(4) }}>
            {(studio.presets.data ?? []).map((p) => (
              <Pressable
                key={p.id}
                accessibilityRole="button"
                accessibilityState={{ selected: c.captions.presetId === p.id }}
                onPress={() => (p.locked ? router.push('/subscription') : studio.update((x) => ({ ...x, captions: { ...x.captions, presetId: p.id, overrides: {} } })))}
                style={{ width: (width - space(10) - 10) / 2, borderRadius: radius.md, borderWidth: 2, borderColor: c.captions.presetId === p.id ? colors.violetBright : colors.line, overflow: 'hidden' }}
              >
                <PresetSwatch style={p.style} />
                <View style={{ padding: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Txt variant="label" color={colors.text} numberOfLines={1} style={{ flex: 1 }}>{p.name}</Txt>
                  {p.locked ? <Badge label={t('common.pro')} tone="violet" /> : null}
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        {tab === 'customize' ? (
          <View style={{ marginTop: space(2) }}>
            <Section title={t('subs.font')}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {CAPTION_FONTS.map((f) => (
                  <Chip key={f} label={f} selected={style.fontFamily === f} onPress={() => override({ fontFamily: f })} />
                ))}
              </ScrollView>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 8 }}>
                {([400, 500, 600, 700, 800, 900] as const).map((w) => (
                  <Chip key={w} label={String(w)} selected={style.fontWeight === w} onPress={() => override({ fontWeight: w })} />
                ))}
              </ScrollView>
            </Section>
            <SliderRow label={t('subs.size')} value={style.fontSize} min={32} max={140} step={2} onChange={(fontSize) => override({ fontSize })} format={(v) => `${v}`} />
            <SliderRow label={t('subs.spacing')} value={style.letterSpacing} min={-2} max={12} step={0.5} onChange={(letterSpacing) => override({ letterSpacing })} format={(v) => `${v}`} />
            <SwitchRow label={t('subs.uppercase')} value={style.uppercase} onChange={(uppercase) => override({ uppercase })} />
            <ColorRow label={t('subs.text')} value={style.textColor} onChange={(textColor) => override({ textColor })} />
            <ColorRow label={t('subs.active')} value={style.activeColor} onChange={(activeColor) => override({ activeColor, activeBoxColor: activeColor === '#FFFFFF' ? style.activeBoxColor : activeColor })} />
            <SwitchRow
              label={t('subs.background')}
              value={!!style.backgroundColor}
              onChange={(on) => override({ backgroundColor: on ? '#0B0B10' : null, backgroundOpacity: on ? 0.75 : 0 })}
            />
            {style.backgroundColor ? (
              <>
                <ColorRow label={t('subs.background')} value={style.backgroundColor} onChange={(backgroundColor) => override({ backgroundColor })} />
                <SliderRow label={t('studio.opacity')} value={style.backgroundOpacity} min={0.1} max={1} step={0.05} onChange={(backgroundOpacity) => override({ backgroundOpacity })} format={(v) => `${Math.round(v * 100)}%`} />
              </>
            ) : null}
            <ColorRow label={t('subs.outline')} value={style.outlineColor} onChange={(outlineColor) => override({ outlineColor })} />
            <SliderRow label={t('subs.outline')} value={style.outlineWidth} min={0} max={12} step={0.5} onChange={(outlineWidth) => override({ outlineWidth })} format={(v) => `${v}`} />
            <SliderRow label={t('subs.shadow')} value={style.shadowDepth} min={0} max={10} step={0.5} onChange={(shadowDepth) => override({ shadowDepth, shadowOpacity: shadowDepth > 0 ? Math.max(style.shadowOpacity, 0.5) : 0 })} format={(v) => `${v}`} />
            <SliderRow label={t('subs.position')} value={style.positionY} min={0.1} max={0.92} step={0.01} onChange={(positionY) => override({ positionY })} format={(v) => `${Math.round(v * 100)}%`} />
            <Section title={t('subs.animation')}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {CAPTION_ANIMATIONS.map((a) => (
                  <Chip key={a} label={t(`anim.${a}`)} selected={style.animation === a} onPress={() => override({ animation: a })} />
                ))}
              </View>
            </Section>
            <Section title={t('subs.display')}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {DISPLAY_MODES.map((m) => (
                  <Chip key={m} label={t(`subs.display.${m}`)} selected={style.displayMode === m} onPress={() => override({ displayMode: m, maxLines: m === 'single-word' ? 1 : style.maxLines })} />
                ))}
              </View>
            </Section>
          </View>
        ) : null}

        {tab === 'words' ? (
          <View style={{ marginTop: space(4), gap: 6 }}>
            {words.map((w) => (
              <WordRow
                key={w.i}
                text={w.text}
                start={w.start}
                onText={(text) => setEdit({ i: w.i, text })}
                onNudge={(d) => setEdit({ i: w.i, start: Math.max(0, w.start + d), end: Math.max(w.start + d + 0.05, w.end + d) })}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function PresetSwatch({ style }: { style: CaptionStyle }) {
  const font = captionFontFace(style.fontFamily, style.fontWeight);
  const box = style.activeEffects.includes('box');
  const w = (s: string) => (style.uppercase ? s.toUpperCase() : s);
  return (
    <View style={{ height: 86, backgroundColor: '#1A1430', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
      <Text
        style={{
          fontFamily: font,
          fontSize: 17,
          color: style.textColor,
          textShadowColor: style.outlineWidth > 0 ? style.outlineColor : 'rgba(0,0,0,0.6)',
          textShadowRadius: style.outlineWidth > 0 ? 3 : 2,
          backgroundColor: style.backgroundColor ?? undefined,
          paddingHorizontal: style.backgroundColor ? 6 : 0,
          textAlign: 'center',
        }}
      >
        <Text style={{ opacity: style.inactiveOpacity }}>{w('Vox ')}</Text>
        <Text style={{ color: style.activeColor, backgroundColor: box ? style.activeBoxColor : undefined, textDecorationLine: style.activeEffects.includes('underline') ? 'underline' : 'none' }}>{w('Studio')}</Text>
        <Text style={{ opacity: style.inactiveOpacity, color: style.keywordColor ?? style.textColor }}>{w(' AI')}</Text>
      </Text>
    </View>
  );
}

function ColorRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ marginVertical: space(2) }}>
      <Txt variant="label" style={{ marginBottom: 6 }}>{label}</Txt>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {PALETTE.map((col) => (
          <Pressable
            key={col}
            accessibilityRole="button"
            accessibilityLabel={`${label} ${col}`}
            onPress={() => onChange(col)}
            style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: col, borderWidth: 2, borderColor: value.toUpperCase() === col ? colors.violetBright : colors.line }}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function WordRow({ text, start, onText, onNudge }: { text: string; start: number; onText: (t: string) => void; onNudge: (d: number) => void }) {
  const t = useT();
  const [value, setValue] = useState(text);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surface, borderRadius: 12, padding: 8, borderWidth: 1, borderColor: colors.lineSoft }}>
      <Txt variant="caption" style={{ width: 52 }}>{formatDuration(start)}.{String(Math.floor((start % 1) * 10))}</Txt>
      <TextInput
        value={value}
        onChangeText={setValue}
        onEndEditing={() => value !== text && onText(value)}
        style={{ flex: 1, color: colors.text, fontSize: 15, paddingVertical: 4 }}
        accessibilityLabel={t('common.word')}
      />
      <IconButton icon="remove" label="-50 ms" size={16} onPress={() => onNudge(-0.05)} />
      <IconButton icon="add" label="+50 ms" size={16} onPress={() => onNudge(0.05)} />
      <Ionicons name="time-outline" size={14} color={colors.faint} />
    </View>
  );
}
