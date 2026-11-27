import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateTtsJobInput, VideoComposition } from '@vox/shared';
import { api } from './api';
import type { CaptionPresetDto, LibraryBackground, Me, Media, Paginated, PlanDto, Project, Render, TextAnalysisResult, TtsJob, Voice } from './types';

export const keys = {
  me: ['me'] as const,
  voices: (language?: string) => ['voices', language ?? 'all'] as const,
  projects: (q?: string) => ['projects', q ?? ''] as const,
  project: (id: string) => ['project', id] as const,
  job: (id: string) => ['tts-job', id] as const,
  jobs: (projectId?: string) => ['tts-jobs', projectId ?? 'all'] as const,
  render: (id: string) => ['render', id] as const,
  renders: (projectId?: string) => ['renders', projectId ?? 'all'] as const,
  captionStyles: ['caption-styles'] as const,
  backgrounds: ['backgrounds'] as const,
  media: (kind?: string) => ['media', kind ?? 'all'] as const,
  plans: ['plans'] as const,
};

export const useMe = (enabled = true) => useQuery({ queryKey: keys.me, queryFn: () => api<Me>('/me'), enabled, staleTime: 20_000 });

export const useVoices = (language?: string) =>
  useQuery({ queryKey: keys.voices(language), queryFn: () => api<Voice[]>(`/voices${language ? `?language=${language}` : ''}`), staleTime: 5 * 60_000 });

export const useProjects = (q?: string) =>
  useQuery({ queryKey: keys.projects(q), queryFn: () => api<Paginated<Project> & { historyEnabled: boolean }>(`/projects?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}`) });

export const useProject = (id: string | null | undefined, opts: { refetchOnMount?: boolean | 'always' } = {}) =>
  useQuery({ queryKey: keys.project(id ?? ''), queryFn: () => api<Project>(`/projects/${id}`), enabled: !!id, refetchOnMount: opts.refetchOnMount ?? true });

const active = (s?: string) => s === 'QUEUED' || s === 'PROCESSING';

/** Polls a generation until it finishes (push notifications also cover the app being closed). */
export const useTtsJob = (id: string | null | undefined, withWords = true) =>
  useQuery({
    queryKey: keys.job(id ?? ''),
    queryFn: () => api<TtsJob>(`/tts/jobs/${id}${withWords ? '?words=1' : ''}`),
    enabled: !!id,
    refetchInterval: (q) => (active(q.state.data?.status) ? 1200 : false),
  });

export const useTtsJobs = (projectId?: string) =>
  useQuery({ queryKey: keys.jobs(projectId), queryFn: () => api<Paginated<TtsJob>>(`/tts/jobs?limit=30${projectId ? `&projectId=${projectId}` : ''}`) });

export const useRender = (id: string | null | undefined) =>
  useQuery({
    queryKey: keys.render(id ?? ''),
    queryFn: () => api<Render>(`/renders/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (active(q.state.data?.status) ? 1500 : false),
  });

export const useRenders = (projectId?: string) =>
  useQuery({ queryKey: keys.renders(projectId), queryFn: () => api<Render[]>(`/renders${projectId ? `?projectId=${projectId}` : ''}`) });

export const useCaptionStyles = () => useQuery({ queryKey: keys.captionStyles, queryFn: () => api<CaptionPresetDto[]>('/caption-styles'), staleTime: 10 * 60_000 });
export const useBackgrounds = () => useQuery({ queryKey: keys.backgrounds, queryFn: () => api<LibraryBackground[]>('/backgrounds'), staleTime: 10 * 60_000 });
export const useMedia = (kind?: string) => useQuery({ queryKey: keys.media(kind), queryFn: () => api<Media[]>(`/media${kind ? `?kind=${kind}` : ''}`) });
export const usePlans = () => useQuery({ queryKey: keys.plans, queryFn: () => api<PlanDto[]>('/billing/plans', { auth: false }), staleTime: 60 * 60_000 });

export const analyzeText = (body: { text: string; language?: string; voiceId?: string; speed?: number }, signal?: AbortSignal) =>
  api<TextAnalysisResult>('/tts/analyze', { body, signal });

export function useCreateTtsJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTtsJobInput) => api<TtsJob>('/tts/jobs', { body }),
    onSuccess: (job) => {
      qc.setQueryData(keys.job(job.id), job);
      void qc.invalidateQueries({ queryKey: keys.me });
      void qc.invalidateQueries({ queryKey: ['tts-jobs'] });
    },
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { title?: string; language?: string; text?: string; voiceId?: string }) => api<Project>('/projects', { body }),
    onSuccess: (p) => {
      qc.setQueryData(keys.project(p.id), p);
      void qc.invalidateQueries({ queryKey: ['projects'] });
    },
  });
}

/** Partial project update with optimistic concurrency (baseVersion). */
export function useUpdateProject(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<Pick<Project, 'title' | 'text' | 'language' | 'voiceId' | 'settings' | 'dictionary'>> & { composition?: VideoComposition; baseVersion?: number }) =>
      api<Project>(`/projects/${id}`, { method: 'PATCH', body }),
    onSuccess: (p) => {
      qc.setQueryData(keys.project(id), p);
      void qc.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: () => {
      void qc.invalidateQueries({ queryKey: keys.project(id) });
    },
  });
}
