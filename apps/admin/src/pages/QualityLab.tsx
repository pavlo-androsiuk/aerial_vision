import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { date, pct, usd } from '../lib/format';
import type { Voice } from '../lib/types';
import { Badge, ErrorBox, Loading, PageHead } from '../components/ui';

const BENCHMARKS: Record<string, string> = {
  pl: 'Zażółć gęślą jaźń. 12 maja 2026 r. o godz. 14:30 prof. Wiśniewski z Łodzi otworzył wystawę w Gdańsku, np. obrazy Matejki.',
  uk: "П'ятниця, 24 серпня 2026 р. О 9:15 у Львові відбудеться зустріч з Ґрицем та Їжаковою щодо ціни 150 гривень.",
  en: "On 3 March 2026, Dr. Siobhan O'Neill met Joaquin Phoenix in Worcester, e.g. to discuss a deal worth 2.5 million dollars.",
};

interface Sample {
  id: string;
  voiceId: string;
  voiceName: string;
  locale: string;
  provider: string;
  model: string;
  status: string;
  audioUrl: string | null;
  durationSec: number | null;
  latencyMs: number | null;
  costUsd: number | null;
  transcript: string | null;
  wer: number | null;
  alignmentSource: string | null;
  avgScore: number | null;
  error: string | null;
}
interface Evaluation {
  id: string;
  language: string;
  text: string;
  createdAt: string;
  samples: Sample[];
}
interface BoardRow {
  voiceId: string;
  voiceName: string;
  locale: string;
  provider: string;
  model: string;
  samples: number;
  avgScore: number | null;
  avgWer: number | null;
  avgLatencyMs: number | null;
  exactTimestamps: boolean;
}

export function QualityLabPage() {
  const qc = useQueryClient();
  const [language, setLanguage] = useState('pl');
  const [text, setText] = useState(BENCHMARKS.pl!);
  const [voiceIds, setVoiceIds] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const voices = useQuery({ queryKey: ['voices', language], queryFn: () => api<Voice[]>(`/admin/voices?language=${language}`) });
  const board = useQuery({ queryKey: ['board', language], queryFn: () => api<BoardRow[]>(`/admin/evaluations/leaderboard/${language}`) });
  const history = useQuery({ queryKey: ['evaluations'], queryFn: () => api<(Evaluation & { _count: { samples: number } })[]>('/admin/evaluations') });
  const create = useMutation({
    mutationFn: () => api<Evaluation>('/admin/evaluations', { body: { language, text, voiceIds } }),
    onSuccess: (e) => {
      setCurrent(e.id);
      void qc.invalidateQueries({ queryKey: ['evaluations'] });
    },
  });

  return (
    <>
      <PageHead
        title="Quality lab"
        sub="Compare providers, models and voices per language: blind listening scores, intelligibility (speech-to-text word error rate), latency, timestamps and cost."
      />
      <div className="grid grid-2">
        <div className="card grid">
          <h2>New comparison</h2>
          <label className="field">
            Language
            <select
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value);
                setText(BENCHMARKS[e.target.value]!);
                setVoiceIds([]);
              }}
            >
              <option value="pl">Polski</option>
              <option value="uk">Українська</option>
              <option value="en">English</option>
            </select>
          </label>
          <label className="field">
            Benchmark text (numbers, dates, names, diacritics…)
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={600} />
          </label>
          <div className="field">
            Voices to compare (max 8)
            <div className="grid" style={{ gap: 6, maxHeight: 220, overflowY: 'auto' }}>
              {(voices.data ?? []).map((v) => (
                <label key={v.id} className="row" style={{ gap: 8 }}>
                  <input
                    type="checkbox"
                    disabled={!v.providerConfigured || (!voiceIds.includes(v.id) && voiceIds.length >= 8)}
                    checked={voiceIds.includes(v.id)}
                    onChange={(e) => setVoiceIds(e.target.checked ? [...voiceIds, v.id] : voiceIds.filter((x) => x !== v.id))}
                  />
                  {v.name} <span className="faint">{v.locale} · {v.ttsProvider.name} · {v.providerModel ?? 'default'} · {v.tier}</span>
                  {!v.providerConfigured && <Badge tone="amber">no key</Badge>}
                </label>
              ))}
            </div>
          </div>
          <ErrorBox error={create.error} />
          <button className="btn btn-primary" disabled={!voiceIds.length || text.length < 10 || create.isPending} onClick={() => create.mutate()}>
            Generate {voiceIds.length} samples
          </button>
          <p className="faint">Each sample costs provider credits (~{text.length} characters × voices).</p>
        </div>
        <div className="card">
          <h2>Leaderboard · {language.toUpperCase()}</h2>
          {board.isLoading ? (
            <Loading />
          ) : (board.data ?? []).length ? (
            <table>
              <thead>
                <tr><th>#</th><th>Voice</th><th>Provider / model</th><th>Score</th><th>WER</th><th>Latency</th><th>Sync</th></tr>
              </thead>
              <tbody>
                {board.data!.map((r, i) => (
                  <tr key={`${r.voiceId}-${r.model}`}>
                    <td>{i + 1}</td>
                    <td>{r.voiceName} <span className="faint">{r.locale}</span></td>
                    <td className="mono">{r.provider} · {r.model}</td>
                    <td>{r.avgScore ? r.avgScore.toFixed(2) : '—'}</td>
                    <td>{pct(r.avgWer)}</td>
                    <td>{r.avgLatencyMs ? `${Math.round(r.avgLatencyMs)} ms` : '—'}</td>
                    <td>{r.exactTimestamps ? <Badge tone="green">exact</Badge> : <Badge>aligned</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="empty">No completed evaluations for this language yet.</div>
          )}
        </div>
      </div>
      <div className="spacer" />
      {current && <EvaluationView id={current} />}
      <div className="spacer" />
      <div className="card">
        <h2>History</h2>
        <table>
          <tbody>
            {(history.data ?? []).map((e) => (
              <tr key={e.id} className="clickable" onClick={() => setCurrent(e.id)}>
                <td>{date(e.createdAt)}</td>
                <td>{e.language.toUpperCase()}</td>
                <td className="muted">{e.text.slice(0, 90)}…</td>
                <td>{e._count.samples} samples</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function EvaluationView({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['evaluation', id],
    queryFn: () => api<Evaluation>(`/admin/evaluations/${id}`),
    refetchInterval: (query) => (query.state.data?.samples.some((s) => s.status === 'QUEUED' || s.status === 'PROCESSING') ? 2000 : false),
  });
  const [blind, setBlind] = useState(true);
  const rate = useMutation({
    mutationFn: ({ sampleId, score }: { sampleId: string; score: number }) => api(`/admin/evaluations/samples/${sampleId}/rate`, { body: { score } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['evaluation', id] });
      void qc.invalidateQueries({ queryKey: ['board'] });
    },
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const e = q.data!;
  return (
    <div className="card grid">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Evaluation · {e.language.toUpperCase()} · {date(e.createdAt)}</h2>
        <label className="row"><input type="checkbox" checked={blind} onChange={(x) => setBlind(x.target.checked)} /> Blind listening (hide voice names)</label>
      </div>
      <div className="muted">“{e.text}”</div>
      {e.samples.map((s, i) => (
        <div key={s.id} className="card grid" style={{ background: 'var(--surface-2)' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{blind ? `Sample ${String.fromCharCode(65 + i)}` : `${s.voiceName} · ${s.provider} · ${s.model}`}</strong>
            <Badge tone={s.status === 'COMPLETED' ? 'green' : s.status === 'FAILED' ? 'red' : undefined}>{s.status}</Badge>
          </div>
          {s.audioUrl && <audio src={s.audioUrl} controls style={{ width: '100%' }} />}
          {s.error && <div className="error-box">{s.error}</div>}
          {s.status === 'COMPLETED' && (
            <div className="muted">
              WER {pct(s.wer)} · {s.durationSec?.toFixed(1)} s · latency {s.latencyMs} ms · cost {usd(s.costUsd ?? 0)} · timestamps {s.alignmentSource ?? '—'}
              {s.transcript ? <div className="faint">STT: “{s.transcript}”</div> : null}
            </div>
          )}
          <div className="row">
            <span className="muted">Naturalness:</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} className={`btn btn-sm ${s.avgScore && Math.round(s.avgScore) === n ? 'btn-primary' : ''}`} disabled={s.status !== 'COMPLETED' || rate.isPending} onClick={() => rate.mutate({ sampleId: s.id, score: n })}>
                {n}
              </button>
            ))}
            {s.avgScore ? <span className="faint">avg {s.avgScore.toFixed(2)}</span> : null}
          </div>
        </div>
      ))}
    </div>
  );
}
