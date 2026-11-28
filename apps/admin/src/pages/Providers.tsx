import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { num, usd } from '../lib/format';
import type { Provider } from '../lib/types';
import { Badge, ErrorBox, Loading, PageHead, Toggle } from '../components/ui';
import { useIsSuper } from '../main';

const LANGS = ['pl', 'uk', 'en'] as const;

export function ProvidersPage() {
  const q = useQuery({ queryKey: ['providers'], queryFn: () => api<Provider[]>('/admin/providers') });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <>
      <PageHead
        title="TTS providers"
        sub="Provider keys live only in the server environment. Priority decides fallback order per language (lower = preferred); pricing drives credits and cost reports."
      />
      <div className="grid">
        {q.data!.map((p) => (
          <ProviderCard key={p.id} p={p} />
        ))}
      </div>
    </>
  );
}

function ProviderCard({ p }: { p: Provider }) {
  const isSuper = useIsSuper();
  const qc = useQueryClient();
  const [pricing, setPricing] = useState(p.pricing);
  const [priority, setPriority] = useState(p.priority);
  const [models, setModels] = useState(p.defaultModels);
  const [budget, setBudget] = useState(p.monthlyBudgetUsd?.toString() ?? '');
  const refresh = () => qc.invalidateQueries({ queryKey: ['providers'] });
  const patch = useMutation({ mutationFn: (body: Record<string, unknown>) => api(`/admin/providers/${p.id}`, { method: 'PATCH', body }), onSuccess: refresh });
  const saveModels = useMutation({ mutationFn: () => api(`/admin/providers/${p.id}/models`, { method: 'PUT', body: models }), onSuccess: refresh });

  return (
    <div className="card grid">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <h2 style={{ margin: 0 }}>{p.name}</h2>
          {p.configured ? <Badge tone="green">API key configured</Badge> : <Badge tone="amber">No API key on server</Badge>}
          <Badge>{p.capabilities.wordTimestamps === 'native' ? 'Native word timestamps' : 'Forced alignment'}</Badge>
          <Badge>{p.voices.enabled} voices on · {p.voices.disabled} off</Badge>
        </div>
        <div className="row">
          <span className="muted">Enabled</span>
          <Toggle label={`Enable ${p.name}`} on={p.enabled} disabled={!isSuper || patch.isPending} onChange={(enabled) => patch.mutate({ enabled })} />
        </div>
      </div>
      <div className="muted">
        This month: {num(p.month.jobs)} jobs ({p.month.failed} failed) · {num(p.month.chars)} chars · {usd(p.month.costUsd)}
        {p.monthlyBudgetUsd ? ` · budget ${usd(p.monthlyBudgetUsd)}, ${usd(p.month.spentInclQueuedUsd)} incl. queued (${p.month.budgetUsedPct}%)` : ''}
      </div>
      {p.month.budgetExceeded ? (
        <div className="error-box">Monthly budget reached – new generations for this provider are routed to equivalent voices of other providers or rejected. Raise the budget to resume.</div>
      ) : p.month.budgetUsedPct !== null && p.month.budgetUsedPct >= 80 ? (
        <div className="notice">{p.month.budgetUsedPct}% of the monthly budget used. Super admins were notified by e-mail.</div>
      ) : null}
      <div className="grid grid-3">
        <div>
          <h2>Priority per language</h2>
          {LANGS.map((l) => (
            <label key={l} className="row" style={{ marginBottom: 6 }}>
              <span style={{ width: 28 }}>{l.toUpperCase()}</span>
              <input disabled={!isSuper} style={{ width: 80 }} inputMode="numeric" value={priority[l] ?? ''} onChange={(e) => setPriority({ ...priority, [l]: Number(e.target.value) })} />
            </label>
          ))}
        </div>
        <div>
          <h2>Default model per language</h2>
          {LANGS.map((l) => (
            <label key={l} className="row" style={{ marginBottom: 6 }}>
              <span style={{ width: 28 }}>{l.toUpperCase()}</span>
              <input disabled={!isSuper} value={models[l] ?? ''} onChange={(e) => setModels({ ...models, [l]: e.target.value })} />
            </label>
          ))}
          {isSuper && (
            <button className="btn btn-sm" disabled={saveModels.isPending} onClick={() => saveModels.mutate()}>Save models</button>
          )}
        </div>
        <div>
          <h2>Monthly budget alert (USD)</h2>
          <input disabled={!isSuper} inputMode="decimal" placeholder="none" value={budget} onChange={(e) => setBudget(e.target.value)} />
        </div>
      </div>
      <div>
        <h2>Pricing per model</h2>
        <table>
          <thead>
            <tr><th>Model</th><th>USD / 1M chars</th><th>Credit multiplier</th><th>Effective USD / 1M credits</th></tr>
          </thead>
          <tbody>
            {Object.entries(pricing).map(([model, x]) => (
              <tr key={model}>
                <td className="mono">{model}</td>
                <td><input disabled={!isSuper} style={{ width: 100 }} value={x.usdPerMillionChars} onChange={(e) => setPricing({ ...pricing, [model]: { ...x, usdPerMillionChars: Number(e.target.value) } })} /></td>
                <td><input disabled={!isSuper} style={{ width: 80 }} value={x.creditMultiplier} onChange={(e) => setPricing({ ...pricing, [model]: { ...x, creditMultiplier: Number(e.target.value) } })} /></td>
                <td>{usd(x.usdPerMillionChars / Math.max(0.1, x.creditMultiplier))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ErrorBox error={patch.error ?? saveModels.error} />
      {isSuper && (
        <div>
          <button
            className="btn btn-primary"
            disabled={patch.isPending}
            onClick={() => patch.mutate({ pricing, priority, monthlyBudgetUsd: budget === '' ? null : Number(budget) })}
          >
            Save pricing & priority
          </button>
        </div>
      )}
    </div>
  );
}
