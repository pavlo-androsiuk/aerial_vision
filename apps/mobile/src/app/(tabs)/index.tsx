import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatNumber } from '@vox/shared';
import { Badge, Banner, Card, EmptyState, IconButton, ProgressBar, Section, Txt } from '../../components/ui';
import { Brand } from '../../components/Brand';
import { ProjectCard } from '../../components/ProjectCard';
import { useMe, useProjects } from '../../lib/queries';
import { useEditor } from '../../stores/editor';
import { useT } from '../../i18n';
import { colors, gradients, radius, space } from '../../theme';

/** Dashboard: quick actions, monthly credits, unfinished draft and recent projects. */
export default function Home() {
  const t = useT();
  const router = useRouter();
  const me = useMe();
  const projects = useProjects();
  const draft = useEditor();
  const usage = me.data?.usage;
  const hasDraft = !!draft.text.trim() && draft.updatedAt > 0;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: space(5), paddingBottom: space(12) }}
        refreshControl={<RefreshControl tintColor={colors.violetBright} refreshing={me.isRefetching || projects.isRefetching} onRefresh={() => void Promise.all([me.refetch(), projects.refetch()])} />}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Brand size={15} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {me.data && me.data.role !== 'USER' ? <IconButton icon="shield-checkmark-outline" label={t('profile.admin')} onPress={() => router.push('/admin')} /> : null}
            <IconButton icon="settings-outline" label={t('settings.title')} onPress={() => router.push('/settings')} />
          </View>
        </View>

        <Txt variant="display" style={{ marginTop: space(7) }}>
          {t('home.greeting')}
          {me.data?.displayName ? `, ${me.data.displayName}` : ''} 👋
        </Txt>
        <Txt color={colors.muted} style={{ marginTop: 4 }}>{t('home.subtitle')}</Txt>

        {me.data && !me.data.emailVerified ? (
          <Banner tone="warning" text={t('editor.verifyFirst')} action={t('auth.verifyTitle')} onAction={() => router.push('/verify-email')} />
        ) : null}

        <View style={{ flexDirection: 'row', gap: space(3), marginTop: space(6) }}>
          <QuickAction icon="mic" title={t('home.newVoice')} body={t('home.newVoiceBody')} onPress={() => { draft.reset(); router.push('/(tabs)/create'); }} primary />
          <QuickAction icon="film" title={t('home.newVideo')} body={t('home.newVideoBody')} onPress={() => router.push('/(tabs)/studio')} />
        </View>

        {usage ? (
          <Card style={{ marginTop: space(5) }} onPress={() => router.push('/subscription')}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space(3) }}>
              <Txt variant="label">{t('home.credits')}</Txt>
              <Badge label={usage.plan.name.toUpperCase()} tone={usage.plan.code === 'FREE' ? 'default' : 'violet'} />
            </View>
            <Txt variant="title">
              {formatNumber(usage.creditsRemaining)} <Txt variant="label">/ {formatNumber(usage.creditLimit)}</Txt>
            </Txt>
            <View style={{ marginTop: space(3) }}>
              <ProgressBar value={usage.creditLimit ? (usage.creditsUsed + usage.creditsReserved) / usage.creditLimit : 0} />
            </View>
            <Txt variant="caption" style={{ marginTop: space(2) }}>
              {t('profile.videoMinutes')}: {Math.round(usage.renderSecondsUsed / 60)} / {Math.round(usage.renderSecondsLimit / 60)} min
            </Txt>
          </Card>
        ) : null}

        {hasDraft ? (
          <Card style={{ marginTop: space(4) }} onPress={() => router.push('/(tabs)/create')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Ionicons name="create-outline" size={22} color={colors.violetBright} />
              <View style={{ flex: 1 }}>
                <Txt variant="heading">{t('home.draft')}</Txt>
                <Txt variant="caption" numberOfLines={1}>{draft.text}</Txt>
              </View>
              <Txt variant="label" color={colors.violetBright}>{t('home.resume')}</Txt>
            </View>
          </Card>
        ) : null}

        <Section
          title={t('home.recent')}
          right={
            <Pressable onPress={() => router.push('/(tabs)/projects')} accessibilityRole="link">
              <Txt variant="label" color={colors.violetBright}>{t('home.seeAll')}</Txt>
            </Pressable>
          }
        >
          {projects.data?.items.length ? (
            <View style={{ gap: space(3) }}>
              {projects.data.items.slice(0, 4).map((p) => (
                <ProjectCard key={p.id} project={p} onPress={() => router.push(p.lastTtsJobId ? `/studio/${p.id}` : '/(tabs)/create')} />
              ))}
            </View>
          ) : (
            <EmptyState icon="sparkles-outline" title={t('projects.empty')} body={t('home.empty')} />
          )}
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

function QuickAction({ icon, title, body, onPress, primary }: { icon: keyof typeof Ionicons.glyphMap; title: string; body: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.85 : 1 })}>
      <LinearGradient colors={primary ? ['#4C2A9E', '#24154A'] : gradients.card} style={{ borderRadius: radius.lg, padding: space(4), minHeight: 140, borderWidth: 1, borderColor: primary ? '#5B3BB0' : colors.lineSoft, justifyContent: 'space-between' }}>
        <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={22} color={colors.text} />
        </View>
        <View>
          <Txt variant="heading">{title}</Txt>
          <Txt variant="caption" color={colors.silver}>{body}</Txt>
        </View>
      </LinearGradient>
    </Pressable>
  );
}
