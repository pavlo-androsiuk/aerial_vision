import { memo, useEffect, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { BounceIn, FadeIn, FadeOut, SlideInDown, useAnimatedStyle, useSharedValue, withTiming, ZoomIn } from 'react-native-reanimated';
import { buildCaptionPages, CaptionStyle, computeCaptionLayout, getCaptionFrame, pickKeywords, WordTiming } from '@vox/shared';
import { captionFontFace } from '../theme';

interface Props {
  words: WordTiming[];
  style: CaptionStyle;
  /** Export frame size – pagination and layout use it so the preview matches the MP4 exactly. */
  exportWidth: number;
  exportHeight: number;
  /** Width of the preview in dp. */
  viewWidth: number;
  time: number;
}

/**
 * Karaoke captions for the live preview. Pages, line breaks, sizes and positions come from the
 * same shared engine that generates the ASS file for FFmpeg, scaled to the preview size.
 */
export function CaptionOverlay({ words, style, exportWidth, exportHeight, viewWidth, time }: Props) {
  const pages = useMemo(() => buildCaptionPages(words, style, exportWidth, exportHeight), [words, style, exportWidth, exportHeight]);
  const layout = useMemo(() => computeCaptionLayout(style, exportWidth, exportHeight), [style, exportWidth, exportHeight]);
  const keywords = useMemo(() => (style.keywordColor ? pickKeywords(words) : new Set<number>()), [words, style.keywordColor]);
  const frame = getCaptionFrame(pages, words, time);
  if (!frame.page) return null;

  const k = viewWidth / exportWidth;
  const lineH = layout.lineHeightPx * k;
  const blockH = lineH * frame.page.lines.length;
  const top = layout.centerYPx * k - blockH / 2;
  const entering =
    style.animation === 'fade' ? FadeIn.duration(160) : style.animation === 'pop' ? ZoomIn.duration(120) : style.animation === 'bounce' ? BounceIn.duration(220) : style.animation === 'slide-up' ? SlideInDown.duration(160) : undefined;

  return (
    <Animated.View
      key={frame.page.index}
      entering={entering}
      exiting={style.animation === 'fade' ? FadeOut.duration(100) : undefined}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { top, bottom: undefined, height: blockH, paddingHorizontal: layout.marginXPx * k }]}
    >
      {frame.page.lines.map((line, li) => (
        <View
          key={li}
          style={{
            height: lineH,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: style.align === 'left' ? 'flex-start' : 'center',
          }}
        >
          <View
            style={[
              { flexDirection: 'row', alignItems: 'center' },
              style.backgroundColor && style.backgroundOpacity > 0
                ? { backgroundColor: hexA(style.backgroundColor, style.backgroundOpacity), paddingHorizontal: layout.backgroundPaddingPx * k, height: lineH, borderRadius: 4 * k }
                : null,
            ]}
          >
            {line.words.map((idx, wi) => (
              <CaptionWord
                key={idx}
                text={style.uppercase ? words[idx]!.text.toLocaleUpperCase() : words[idx]!.text}
                active={idx === frame.activeWord}
                hidden={style.displayMode === 'reveal' && idx !== frame.activeWord && words[idx]!.start > time}
                keyword={keywords.has(idx)}
                style={style}
                fontSize={layout.fontSizePx * k}
                outline={layout.outlinePx * k}
                shadow={layout.shadowPx * k}
                blur={layout.blurPx * k}
                letterSpacing={layout.letterSpacingPx * k}
                gap={wi < line.words.length - 1 ? layout.fontSizePx * k * 0.27 : 0}
              />
            ))}
          </View>
        </View>
      ))}
    </Animated.View>
  );
}

const OUTLINE_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.7, 0.7],
  [-0.7, 0.7],
  [0.7, -0.7],
  [-0.7, -0.7],
] as const;

const CaptionWord = memo(function CaptionWord({
  text,
  active,
  hidden,
  keyword,
  style,
  fontSize,
  outline,
  shadow,
  blur,
  letterSpacing,
  gap,
}: {
  text: string;
  active: boolean;
  hidden: boolean;
  keyword: boolean;
  style: CaptionStyle;
  fontSize: number;
  outline: number;
  shadow: number;
  blur: number;
  letterSpacing: number;
  gap: number;
}) {
  const scale = useSharedValue(1);
  useEffect(() => {
    scale.value = withTiming(active && style.activeEffects.includes('scale') ? style.activeScale : 1, { duration: 90 });
  }, [active, style.activeEffects, style.activeScale, scale]);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const colorActive = style.activeEffects.includes('color') || style.activeEffects.includes('box');
  const color = active && colorActive ? style.activeColor : !active && keyword && style.keywordColor ? style.keywordColor : style.textColor;
  const opacity = hidden ? 0 : active ? 1 : style.inactiveOpacity;
  const fontFamily = captionFontFace(style.fontFamily, style.fontWeight);
  const base = { fontFamily, fontSize, letterSpacing, lineHeight: fontSize * 1.25, includeFontPadding: false } as const;
  const box = active && style.activeEffects.includes('box');
  const extra = active && style.activeEffects.includes('scale') ? ((style.activeScale - 1) * text.length * fontSize * 0.55) / 2 : 0;

  return (
    // RN transforms do not affect layout (libass does): reserve the extra width of a scaled active word.
    <Animated.View style={[{ marginLeft: extra, marginRight: gap + extra, opacity }, animated]}>
      <View style={box ? { backgroundColor: style.activeBoxColor, paddingHorizontal: fontSize * 0.12, borderRadius: fontSize * 0.08 } : null}>
        {outline > 0 && !box
          ? OUTLINE_DIRS.map(([dx, dy], i) => (
              <Text key={i} style={[base, styles.abs, { color: style.outlineColor, transform: [{ translateX: dx * outline }, { translateY: dy * outline }] }]}>
                {text}
              </Text>
            ))
          : null}
        <Text
          style={[
            base,
            {
              color,
              textDecorationLine: active && style.activeEffects.includes('underline') ? 'underline' : 'none',
              textShadowColor: style.shadowOpacity > 0 ? hexA(style.shadowColor, style.shadowOpacity) : 'transparent',
              textShadowOffset: { width: shadow, height: shadow },
              textShadowRadius: Math.max(blur, shadow > 0 ? 1 : 0),
            },
          ]}
        >
          {text}
        </Text>
      </View>
    </Animated.View>
  );
});

function hexA(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

const styles = StyleSheet.create({ abs: { position: 'absolute', left: 0, top: 0 } });
