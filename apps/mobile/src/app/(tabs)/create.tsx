import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Ionicons } from '@expo/vector-icons';
import { analyzeText as analyzeLocal, formatDuration, formatNumber, formatPause, LANGUAGE_META, MAX_PREVIEW_LENGTH, stripMarkup } from '@vox/shared';
import { Badge, Banner, Button, Card, Chip, IconButton, Segmented, SliderRow, Txt } from '../../components/ui';
import { api } from '../../lib/api';
import { analyzeText, useCreateProject, useCreateTtsJob, useMe, useVoices } from '../../lib/queries';
import { errorMessage, isPlanError, showError } from '../../lib/errors';
import type { TextAnalysisResult, TtsJob, Voice } from '../../lib/types';
import { useEditor } from '../../stores/editor';
import { useSettings } from '../../stores/settings';
import { useT } from '../../i18n';
import { colors, fonts, radius, space } from '../../theme';

export default function CreateVoice() {
  const t = useT();
  const router = useRouter();
  const lang = useSettings((s) => s.appLanguage);
  const ed = useEditor();
  const me = useMe();
  const voices = useVoices(ed.language);
  const createJob = useCreateTtsJob();
  const createProject = useCreateProject();
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [gender, setGender] = useState<'female' | 'male'>('female');
  const [server, setServer] = useState<TextAnalysisResult | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const preview = useAudioPlayer(null, { updateInterval: 200 });
  const previewStatus = useAudioPlayerStatus(preview);

  const voice: Voice | undefined = voices.data?.find((v) => v.id === ed.voiceId);
  const caps = voice?.capabilities;

  // Instant local analysis (no network) + debounced server analysis (credits, plan limits).
  const local = useMemo(() => analyzeLocal(ed.text, { selectedLanguage: ed.language, speed: ed.settings.speed, dictionary: ed.dictionary }), [ed.text, ed.language, ed.settings.speed, ed.dictionary]);
  useEffect(() => {
    if (!ed.text.trim()) {
      setServer(null);
      return;
    }
    const ctrl = new AbortController();
    const h = setTimeout(() => {
      analyzeText({ text: ed.text, language: ed.language, voiceId: ed.voiceId ?? undefined, speed: ed.settings.speed }, ctrl.signal)
        .then(setServer)
        .catch(() => undefined);
    }, 600);
    return () => {
      clearTimeout(h);
      ctrl.abort();
    };
  }, [ed.text, ed.language, ed.voiceId, ed.settings.speed]);

  // Pick a sensible default voice for the language/gender/accent.
  useEffect(() => {
    if (!voices.data?.length) return;
    if (voice && voice.language === ed.language) return;
    const candidates = voices.data.filter((v) => v.gender === gender && !v.locked && (!ed.locale || v.locale === ed.locale));
    const pick = candidates.find((v) => v.profile === 'calm') ?? candidates[0] ?? voices.data.find((v) => !v.locked);
    if (pick) ed.setVoice(pick.id, pick.defaultSettings);
  }, [voices.data, ed.language, ed.locale, gender]); // eslint-disable-line react-hooks/exhaustive-deps

  const voiceList = (voices.data ?? []).filter((v) => v.gender === gender && (!ed.locale || v.locale === ed.locale));
  const mismatch = local.warnings.find((w) => w.code === 'LANGUAGE_MISMATCH');
  const mixed = local.warnings.find((w) => w.code === 'MIXED_LANGUAGES');
  const tooLong = server ? server.billableChars > server.maxCharsPerGeneration : false;
  const credits = server?.credits ?? local.billableChars;

  function insertAtCursor(snippet: string) {
    const { start, end } = selection;
    const before = ed.text.slice(0, start);
    const after = ed.text.slice(end);
    const pad = before && !before.endsWith(' ') ? ' ' : '';
    ed.setText(`${before}${pad}${snippet} ${after}`);
  }

  function emphasize() {
    const { start, end } = selection;
    if (end <= start) return;
    ed.setText(`${ed.text.slice(0, start)}*${ed.text.slice(start, end)}*${ed.text.slice(end)}`);
  }

  async function paste() {
    const s = await Clipboard.getStringAsync();
    if (s) ed.setText(ed.text ? `${ed.text}\n${s}` : s);
  }

  /** Project row on the server (created lazily) so generations are kept in history. */
  async function ensureProject(): Promise<string> {
    const title = ed.title || stripMarkup(ed.text).split(/\s+/).slice(0, 6).join(' ').slice(0, 60) || 'VOX';
    if (ed.projectId) {
      await api(`/projects/${ed.projectId}`, {
        method: 'PATCH',
        body: { text: ed.text, language: ed.language, voiceId: ed.voiceId, settings: ed.settings, dictionary: ed.dictionary },
      }).catch(async (e) => {
        if ((e as { status?: number }).status === 404) ed.setProject(null);
        else throw e;
      });
      if (useEditor.getState().projectId) return ed.projectId;
    }
    const p = await createProject.mutateAsync({ title, language: ed.language, text: ed.text, voiceId: ed.voiceId ?? undefined });
    await api(`/projects/${p.id}`, { method: 'PATCH', body: { settings: ed.settings, dictionary: ed.dictionary } });
    ed.setProject(p.id, title);
    return p.id;
  }

  async function generate() {
    if (!ed.voiceId) return router.push('/voices');
    try {
      const projectId = await ensureProject();
      const job = await createJob.mutateAsync({
        text: ed.text,
        language: ed.language,
        voiceId: ed.voiceId,
        settings: ed.settings,
        dictionary: ed.dictionary,
        expandAbbreviations: true,
        projectId,
        idempotencyKey: `gen-${projectId}-${hash(ed.text + ed.voiceId + JSON.stringify(ed.settings))}`,
      });
      router.push(`/player/${job.id}`);
    } catch (e) {
      if (isPlanError(e)) router.push('/subscription');
      showError(e);
    }
  }

  async function previewFragment() {
    if (!ed.voiceId) return;
    const { start, end } = selection;
    let fragment = end > start ? ed.text.slice(start, end) : ed.text.split(/(?<=[.!?…])\s+/)[0] ?? '';
    fragment = fragment.slice(0, MAX_PREVIEW_LENGTH).trim();
    if (!fragment) return;
    setPreviewing(true);
    try {
      const res = await api<TtsJob>('/tts/preview', { body: { text: fragment, language: ed.language, voiceId: ed.voiceId, settings: ed.settings, dictionary: ed.dictionary } });
      if (res.audioUrl) {
        preview.replace({ uri: res.audioUrl });
        preview.play();
      }
    } catch (e) {
      showError(e);
    } finally {
      setPreviewing(false);
    }
  }

  const meta = LANGUAGE_META[ed.language];
  const unverified = me.data && !me.data.emailVerified;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: space(5), paddingBottom: space(16) }} keyboardShouldPersistTaps="handled">
          <View style={styles.rowBetween}>
            <Txt variant="title">{t('editor.title')}</Txt>
            <Pressable onPress={() => router.push('/language')} style={styles.langPill} accessibilityRole="button" accessibilityLabel={t('editor.language')}>
              <Txt>{meta.flag}</Txt>
              <Txt variant="label" color={colors.text}>
                {meta.nativeLabel}
                {ed.locale ? ` · ${ed.locale.slice(3)}` : ''}
              </Txt>
              <Ionicons name="chevron-down" size={14} color={colors.muted} />
            </Pressable>
          </View>

          {unverified ? <Banner tone="warning" text={t('editor.verifyFirst')} action={t('auth.verifyTitle')} onAction={() => router.push('/verify-email')} /> : null}

          <Card style={{ marginTop: space(4), padding: 0 }}>
            <TextInput
              value={ed.text}
              onChangeText={ed.setText}
              onSelectionChange={(e) => setSelection(e.nativeEvent.selection)}
              multiline
              placeholder={t('editor.placeholder')}
              placeholderTextColor={colors.faint}
              style={styles.textarea}
              textAlignVertical="top"
              autoCorrect={false}
              accessibilityLabel={t('editor.placeholder')}
            />
            <View style={styles.toolbar}>
              <IconButton icon="clipboard-outline" label={t('editor.paste')} size={18} onPress={paste} />
              <IconButton icon="pause-outline" label={t('editor.addPause')} size={18} onPress={() => insertAtCursor(formatPause(1))} />
              <IconButton icon="star-outline" label={t('editor.emphasis')} size={18} onPress={emphasize} />
              <IconButton icon="chatbubble-ellipses-outline" label={t('editor.pronunciation')} size={18} onPress={() => router.push('/pronunciation')} active={ed.dictionary.length > 0} />
              <View style={{ flex: 1 }} />
              <IconButton icon="trash-outline" label={t('editor.clear')} size={18} onPress={() => ed.setText('')} />
            </View>
          </Card>

          <View style={[styles.rowBetween, { marginTop: space(2) }]}>
            <Txt variant="caption">
              {formatNumber(local.billableChars)} {t('editor.chars')} · {t('editor.duration')} {formatDuration(local.estimatedDurationSec)}
            </Txt>
            <Txt variant="caption" color={tooLong || server?.exceedsCredits ? colors.danger : colors.faint}>
              {t('editor.cost')}: {formatNumber(credits)} · {t('editor.remaining')}: {formatNumber(server?.creditsRemaining ?? me.data?.usage.creditsRemaining ?? 0)}
            </Txt>
          </View>
          {local.detection.language !== 'unknown' && ed.text.length > 12 ? (
            <Txt variant="caption" style={{ marginTop: 2 }}>
              {t('editor.detected')}: {local.detection.language.toUpperCase()} ({Math.round(local.detection.confidence * 100)}%)
            </Txt>
          ) : null}
          {mismatch && local.suggestedLanguage ? (
            <Banner
              tone="warning"
              text={t('editor.mismatch')}
              action={`${t('editor.switchTo')} ${local.suggestedLanguage.toUpperCase()}`}
              onAction={() => ed.setLanguage(local.suggestedLanguage!)}
            />
          ) : null}
          {mixed ? <Banner tone="info" text={t('editor.mixed')} /> : null}
          {local.warnings.some((w) => w.code === 'UNSUPPORTED_LANGUAGE') ? <Banner tone="danger" text={local.warnings.find((w) => w.code === 'UNSUPPORTED_LANGUAGE')!.message} /> : null}
          {tooLong ? <Banner tone="danger" text={t('errors.TEXT_TOO_LONG')} action={t('common.upgrade')} onAction={() => router.push('/subscription')} /> : null}

          <View style={[styles.rowBetween, { marginTop: space(6), marginBottom: space(3) }]}>
            <Txt variant="overline">{t('editor.voice')}</Txt>
            <Pressable onPress={() => router.push('/voices')} accessibilityRole="link">
              <Txt variant="label" color={colors.violetBright}>{t('voices.title')} ›</Txt>
            </Pressable>
          </View>
          <Segmented
            value={gender}
            onChange={(g) => setGender(g)}
            options={[
              { value: 'female', label: t('editor.female') },
              { value: 'male', label: t('editor.male') },
            ]}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: space(3) }}>
            {voiceList.map((v) => (
              <Chip
                key={v.id}
                label={`${v.name} · ${v.profileLabel[lang]}${v.locale.startsWith('en') ? ` · ${v.locale.slice(3)}` : ''}`}
                selected={v.id === ed.voiceId}
                locked={v.locked}
                onPress={() => (v.locked ? router.push('/subscription') : ed.setVoice(v.id, v.defaultSettings))}
              />
            ))}
          </ScrollView>
          {voice ? (
            <Pressable onPress={() => router.push(`/voices/${voice.id}`)} accessibilityRole="button">
              <Txt variant="caption">
                {voice.description} <Txt variant="caption" color={colors.violetBright}>▶ {t('voices.sample')}</Txt>
              </Txt>
            </Pressable>
          ) : null}

          <Pressable onPress={() => setShowAdvanced(!showAdvanced)} style={[styles.rowBetween, { marginTop: space(5) }]} accessibilityRole="button">
            <Txt variant="overline">{t('editor.advanced')}</Txt>
            <Ionicons name={showAdvanced ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
          </Pressable>
          <SliderRow
            label={t('editor.speed')}
            value={ed.settings.speed}
            min={caps?.speed?.min ?? 0.7}
            max={caps?.speed?.max ?? 1.2}
            step={0.05}
            onChange={(v) => ed.setSettings({ speed: v })}
            format={(v) => `${v.toFixed(2)}×`}
          />
          {showAdvanced ? (
            <>
              <SliderRow
                label={t('editor.pitch')}
                value={ed.settings.pitch}
                min={caps?.pitch?.min ?? -12}
                max={caps?.pitch?.max ?? 12}
                step={1}
                disabled={!caps?.pitch}
                hint={!caps?.pitch ? t('editor.notSupported') : undefined}
                onChange={(v) => ed.setSettings({ pitch: v })}
                format={(v) => `${v > 0 ? '+' : ''}${v} st`}
              />
              <SliderRow
                label={t('editor.style')}
                value={ed.settings.style}
                min={0}
                max={1}
                step={0.05}
                disabled={!caps?.style}
                hint={!caps?.style ? t('editor.notSupported') : undefined}
                onChange={(v) => ed.setSettings({ style: v })}
                format={(v) => `${Math.round(v * 100)}%`}
              />
              <SliderRow
                label={t('editor.stability')}
                value={ed.settings.stability}
                min={0}
                max={1}
                step={0.05}
                disabled={!caps?.stability}
                hint={!caps?.stability ? t('editor.notSupported') : undefined}
                onChange={(v) => ed.setSettings({ stability: v })}
                format={(v) => `${Math.round(v * 100)}%`}
              />
            </>
          ) : null}

          <View style={{ gap: space(3), marginTop: space(6) }}>
            <Button
              title={previewStatus.playing ? t('common.pause') : t('editor.previewFragment')}
              variant="secondary"
              icon={previewStatus.playing ? 'pause' : 'headset-outline'}
              loading={previewing}
              disabled={!ed.text.trim() || !ed.voiceId || !!unverified}
              onPress={() => (previewStatus.playing ? preview.pause() : void previewFragment())}
            />
            <Txt variant="caption" style={{ textAlign: 'center' }}>{t('editor.selectFragment')}</Txt>
            <Button
              title={t('editor.generate')}
              icon="sparkles"
              loading={createJob.isPending || createProject.isPending}
              disabled={!ed.text.trim() || !ed.voiceId || tooLong || !!unverified}
              onPress={() => void generate()}
            />
            {createJob.error ? <Txt variant="caption" color={colors.danger}>{errorMessage(createJob.error)}</Txt> : null}
            {voice && voice.capabilities.wordTimestamps === 'native' ? <Badge label={t('voices.exactSync')} tone="success" /> : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  langPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 7 },
  textarea: { outlineStyle: 'none' as never, minHeight: 200, maxHeight: 380, color: colors.text, fontFamily: fonts.regular, fontSize: 17, lineHeight: 25, padding: space(4) },
  toolbar: { flexDirection: 'row', gap: 8, padding: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
});
