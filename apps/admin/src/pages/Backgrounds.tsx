import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Badge, ErrorBox, Loading, PageHead, Toggle } from '../components/ui';

interface Bg {
  id: string;
  name: string;
  category: string;
  tier: string;
  enabled: boolean;
  thumbnailUrl: string | null;
  url: string;
  media: { kind: string; width: number | null; height: number | null; durationSec: number | null };
}

export function BackgroundsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['backgrounds'], queryFn: () => api<Bg[]>('/admin/backgrounds') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['backgrounds'] });
  const patch = useMutation({ mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api(`/admin/backgrounds/${id}`, { method: 'PATCH', body }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api(`/admin/backgrounds/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const [form, setForm] = useState({ name: '', category: 'Gradients', tier: 'basic' });
  const [file, setFile] = useState<File | null>(null);
  const upload = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('file', file!);
      fd.append('name', form.name);
      fd.append('category', form.category);
      fd.append('tier', form.tier);
      return api('/admin/backgrounds', { form: fd });
    },
    onSuccess: () => {
      setFile(null);
      setForm({ ...form, name: '' });
      void refresh();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (file) upload.mutate();
  };
  return (
    <>
      <PageHead title="Background library" sub="Ready-made photo and video backgrounds offered in Video Studio. Pro items require a paid plan." />
      <form className="card row" onSubmit={submit} style={{ marginBottom: 16, alignItems: 'flex-end' }}>
        <label className="field">Name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="field">Category<input required value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></label>
        <label className="field">Tier
          <select value={form.tier} onChange={(e) => setForm({ ...form, tier: e.target.value })}><option value="basic">basic</option><option value="pro">pro</option></select>
        </label>
        <label className="field">Image or video<input type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        <button className="btn btn-primary" disabled={!file || upload.isPending}>{upload.isPending ? 'Uploading…' : 'Upload'}</button>
      </form>
      <ErrorBox error={upload.error ?? patch.error ?? remove.error} />
      {q.isLoading ? <Loading /> : <ErrorBox error={q.error} />}
      <div className="grid grid-4">
        {(q.data ?? []).map((b) => (
          <div key={b.id} className="card grid" style={{ padding: 12 }}>
            <div style={{ aspectRatio: '9 / 16', borderRadius: 10, overflow: 'hidden', background: '#000' }}>
              {b.media.kind === 'VIDEO' ? (
                <video src={b.url} poster={b.thumbnailUrl ?? undefined} muted loop playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} onMouseEnter={(e) => void e.currentTarget.play()} onMouseLeave={(e) => e.currentTarget.pause()} />
              ) : (
                <img src={b.thumbnailUrl ?? b.url} alt={b.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              )}
            </div>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong>{b.name}</strong>
              <Toggle label={`Enable ${b.name}`} on={b.enabled} onChange={(enabled) => patch.mutate({ id: b.id, body: { enabled } })} />
            </div>
            <div className="row">
              <Badge>{b.category}</Badge>
              <Badge tone={b.tier === 'pro' ? 'violet' : undefined}>{b.tier}</Badge>
              <Badge>{b.media.kind === 'VIDEO' ? `video ${b.media.durationSec?.toFixed(0)}s` : 'image'}</Badge>
            </div>
            <button className="btn btn-sm btn-danger" onClick={() => confirm(`Delete "${b.name}"?`) && remove.mutate(b.id)}>Delete</button>
          </div>
        ))}
      </div>
    </>
  );
}
