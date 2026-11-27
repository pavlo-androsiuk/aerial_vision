import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { pct } from '../lib/format';
import type { Voice } from '../lib/types';
import { Badge, Drawer, ErrorBox, Loading, PageHead, Toggle } from '../components/ui';

const LOCALES: Record<string, string[]> = { pl: ['pl-PL'], uk: ['uk-UA'], en: ['en-US', 'en-GB'] };

export function VoicesPage() {
  const [language, setLanguage] = useState('pl');
  const [adding, setAdding] = useState(false);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['voices', language], queryFn: () => api<Voice[]>(`/admin/voices?language=${language}`) });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api(`/admin/voices/${id}`, { method: 'PATCH', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['voices'] }),
  });
  const sample = useMutation({ mutationFn: (id: string) => api(`/admin/voices/${id}/sample`, { method: 'POST' }) });
  const [playing, setPlaying] = useState<string | null>(null);

  async function play(id: string) {
    const res = await api<{ url: string }>(`/voices/${id}/sample`);
    setPlaying(res.url);
  }

  return (
    <>
      <PageHead
        title="Voice library"
        sub="Native voices per language. Disabled voices are invisible in the app. Quality score comes from blind ratings in the Quality lab."
        actions={
          <>
            <select value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language">
              <option value="pl">Polski</option>
              <option value="uk">Українська</option>
              <option value="en">English</option>
            </select>
            <button className="btn btn-primary" onClick={() => setAdding(true)}>Add voice</button>
          </>
        }
      />
      {playing && (
        <div className="card row" style={{ marginBottom: 16 }}>
          <audio src={playing} controls autoPlay style={{ width: '100%' }} />
        </div>
      )}
      <ErrorBox error={update.error ?? sample.error} />
      <div className="card table-wrap">
        {q.isLoading ? (
          <Loading />
        ) : (
          <table>
            <thead>
              <tr><th>Voice</th><th>Locale</th><th>Profile</th><th>Tier</th><th>Provider / model</th><th>Quality</th><th>WER</th><th>Enabled</th><th /></tr>
            </thead>
            <tbody>
              {(q.data ?? []).map((v) => (
                <tr key={v.id}>
                  <td>
                    <div>{v.name} <span className="faint">({v.gender === 'female' ? '♀' : '♂'})</span></div>
                    <div className="faint" style={{ maxWidth: 280 }}>{v.description}</div>
                  </td>
                  <td>{v.locale}</td>
                  <td>{v.profile}</td>
                  <td>
                    <select value={v.tier} onChange={(e) => update.mutate({ id: v.id, body: { tier: e.target.value } })} aria-label="Tier">
                      <option>basic</option>
                      <option>standard</option>
                      <option>premium</option>
                    </select>
                  </td>
                  <td>
                    <div>{v.ttsProvider.name} {!v.providerConfigured && <Badge tone="amber">no key</Badge>}</div>
                    <div className="faint mono">{v.providerModel ?? 'provider default'}</div>
                  </td>
                  <td>{v.qualityScore ? `${v.qualityScore.toFixed(1)} / 5` : '—'}</td>
                  <td>{pct(v.lastWer)}</td>
                  <td><Toggle label={`Enable ${v.name}`} on={v.enabled} onChange={(enabled) => update.mutate({ id: v.id, body: { enabled } })} /></td>
                  <td>
                    <div className="row">
                      <button className="btn btn-sm" disabled={!v.providerConfigured} onClick={() => play(v.id)}>▶ Sample</button>
                      <button className="btn btn-sm" disabled={!v.providerConfigured || sample.isPending} onClick={() => sample.mutate(v.id)} title="Regenerate sample">↻</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Drawer open={adding} onClose={() => setAdding(false)}>
        <AddVoiceForm onDone={() => { setAdding(false); void qc.invalidateQueries({ queryKey: ['voices'] }); }} />
      </Drawer>
    </>
  );
}

function AddVoiceForm({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ name: '', provider: 'elevenlabs', providerVoiceId: '', providerModel: '', language: 'pl', locale: 'pl-PL', gender: 'female', profile: 'news', tier: 'standard', description: '' });
  const create = useMutation({ mutationFn: () => api('/admin/voices', { body: { ...f, providerModel: f.providerModel || null, enabled: false } }), onSuccess: onDone });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };
  return (
    <form className="grid" onSubmit={submit}>
      <h1>Add voice</h1>
      <p className="muted">New voices start disabled. Run a Quality lab evaluation before enabling them for users.</p>
      <label className="field">Display name<input required value={f.name} onChange={set('name')} /></label>
      <div className="grid grid-2">
        <label className="field">Provider
          <select value={f.provider} onChange={set('provider')}>
            <option value="elevenlabs">ElevenLabs</option><option value="google">Google</option><option value="azure">Azure</option><option value="openai">OpenAI</option>
          </select>
        </label>
        <label className="field">Provider voice ID<input required value={f.providerVoiceId} onChange={set('providerVoiceId')} /></label>
        <label className="field">Model (optional)<input value={f.providerModel} onChange={set('providerModel')} placeholder="provider default" /></label>
        <label className="field">Language
          <select value={f.language} onChange={(e) => setF({ ...f, language: e.target.value, locale: LOCALES[e.target.value]![0]! })}>
            <option value="pl">pl</option><option value="uk">uk</option><option value="en">en</option>
          </select>
        </label>
        <label className="field">Locale
          <select value={f.locale} onChange={set('locale')}>{LOCALES[f.language]!.map((l) => <option key={l}>{l}</option>)}</select>
        </label>
        <label className="field">Gender<select value={f.gender} onChange={set('gender')}><option>female</option><option>male</option></select></label>
        <label className="field">Profile<select value={f.profile} onChange={set('profile')}><option>news</option><option>calm</option><option>commercial</option></select></label>
        <label className="field">Tier<select value={f.tier} onChange={set('tier')}><option>basic</option><option>standard</option><option>premium</option></select></label>
      </div>
      <label className="field">Description<textarea value={f.description} onChange={set('description')} /></label>
      <ErrorBox error={create.error} />
      <button className="btn btn-primary" disabled={create.isPending}>Create voice</button>
    </form>
  );
}
