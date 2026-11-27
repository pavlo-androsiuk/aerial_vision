import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CAPTION_PRESETS, CaptionStyle, resolveCaptionStyle, VideoComposition, videoCompositionSchema } from '@vox/shared';
import { api, ApiError } from '../lib/api';
import { keys, useBackgrounds, useCaptionStyles, useMe, useMedia, useProject, useTtsJob } from '../lib/queries';
import type { Project } from '../lib/types';
import type { CanvasAssets } from '../components/VideoCanvas';

export type SaveState = 'saved' | 'saving' | 'pending' | 'offline' | 'conflict';

/**
 * Everything a Video Studio screen needs: project, voice-over (audio + word timings), resolved
 * caption style, media URLs, plan limits, plus `update()` which applies changes instantly to the
 * preview and autosaves them (debounced, optimistic concurrency, retried when offline).
 */
export function useStudio(projectId: string) {
  const qc = useQueryClient();
  // Always re-read on open: the worker attaches new voice-overs to the project in the background.
  const project = useProject(projectId, { refetchOnMount: 'always' });
  const composition = project.data ? videoCompositionSchema.parse(project.data.composition ?? {}) : null;
  const ttsJobId = composition?.voice.ttsJobId ?? project.data?.lastTtsJobId ?? null;
  const job = useTtsJob(ttsJobId, true);
  const presets = useCaptionStyles();
  const media = useMedia();
  const library = useBackgrounds();
  const me = useMe();
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const dirty = useRef(false);

  const flush = useCallback(async () => {
    if (saving.current || !dirty.current) return;
    const current = qc.getQueryData<Project>(keys.project(projectId));
    if (!current) return;
    saving.current = true;
    dirty.current = false;
    setSaveState('saving');
    try {
      const saved = await api<Project>(`/projects/${projectId}`, { method: 'PATCH', body: { composition: current.composition, baseVersion: current.version } });
      const latest = qc.getQueryData<Project>(keys.project(projectId));
      // keep newer local edits made while the request was in flight
      qc.setQueryData<Project>(keys.project(projectId), { ...saved, composition: dirty.current && latest ? latest.composition : saved.composition });
      setSaveState(dirty.current ? 'pending' : 'saved');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VERSION_CONFLICT') {
        setSaveState('conflict');
        await qc.invalidateQueries({ queryKey: keys.project(projectId) });
      } else if (e instanceof ApiError && e.code === 'NETWORK') {
        dirty.current = true;
        setSaveState('offline');
        timer.current = setTimeout(() => void flush(), 4000);
      } else {
        setSaveState('saved');
        throw e;
      }
    } finally {
      saving.current = false;
      if (dirty.current && !timer.current) timer.current = setTimeout(() => void flush(), 400);
    }
  }, [projectId, qc]);

  const update = useCallback(
    (fn: (c: VideoComposition) => VideoComposition) => {
      const current = qc.getQueryData<Project>(keys.project(projectId));
      if (!current) return;
      const next = videoCompositionSchema.parse(fn(videoCompositionSchema.parse(current.composition ?? {})));
      qc.setQueryData<Project>(keys.project(projectId), { ...current, composition: next });
      dirty.current = true;
      setSaveState('pending');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        void flush().catch(() => undefined);
      }, 700);
    },
    [projectId, qc, flush],
  );

  // Save immediately when leaving the screen.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      void flush().catch(() => undefined);
    },
    [flush],
  );

  const preset = useMemo(() => {
    const id = composition?.captions.presetId;
    return presets.data?.find((p) => p.id === id) ?? null;
  }, [presets.data, composition?.captions.presetId]);

  const style: CaptionStyle | null = useMemo(() => {
    if (!composition) return null;
    const base = preset?.style ?? (CAPTION_PRESETS.find((p) => p.id === composition.captions.presetId) ?? CAPTION_PRESETS[0]!).style;
    try {
      return resolveCaptionStyle(base, composition.captions.overrides);
    } catch {
      return base;
    }
  }, [composition, preset]);

  const assets: CanvasAssets & { musicUrl: string | null } = useMemo(() => {
    if (!composition) return { background: null, logoUrl: null, musicUrl: null };
    const bg = composition.background;
    let background: CanvasAssets['background'] = null;
    if (bg.type === 'library' && bg.libraryId) {
      const item = library.data?.find((b) => b.id === bg.libraryId);
      if (item) background = { kind: item.kind, url: item.url, durationSec: item.durationSec, posterUrl: item.thumbnailUrl };
    } else if ((bg.type === 'image' || bg.type === 'video') && bg.mediaId) {
      const m = media.data?.find((x) => x.id === bg.mediaId);
      if (m) background = { kind: m.kind === 'VIDEO' ? 'VIDEO' : 'IMAGE', url: m.url, durationSec: m.durationSec, posterUrl: m.thumbnailUrl };
    }
    const logo = composition.logo ? media.data?.find((x) => x.id === composition.logo!.mediaId) : undefined;
    const music = composition.music ? media.data?.find((x) => x.id === composition.music!.mediaId) : undefined;
    return { background, logoUrl: logo?.url ?? null, musicUrl: music?.url ?? null };
  }, [composition, media.data, library.data]);

  const words = job.data?.words ?? [];
  const voiceDuration = job.data?.durationSec ?? 0;
  const totalDuration = composition ? composition.voice.delaySec + voiceDuration + composition.padEndSec : 0;

  return {
    project,
    composition,
    job,
    words,
    style,
    preset,
    presets,
    assets,
    media,
    library,
    me,
    plan: me.data?.usage.plan ?? null,
    update,
    saveState,
    flush,
    voiceDuration,
    totalDuration,
  };
}
