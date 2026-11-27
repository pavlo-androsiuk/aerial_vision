import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { worstCaseMonthlyCostUsd } from '@vox/shared';
import { api } from '../lib/api';
import { num, usd } from '../lib/format';
import type { Plan, Provider } from '../lib/types';
import { Badge, ErrorBox, Loading, PageHead, Toggle } from '../components/ui';
import { useIsSuper } from '../main';

const NUMERIC: { key: keyof Plan; label: string; nullable?: boolean }[] = [
  { key: 'monthlyCredits', label: 'Monthly credits' },
  { key: 'dailyGenerations', label: 'Daily generations', nullable: true },
  { key: 'maxCharsPerGeneration', label: 'Max chars / generation' },
  { key: 'maxProjects', label: 'Max projects', nullable: true },
  { key: 'monthlyRenderSeconds', label: 'Video export s / month' },
  { key: 'maxUploadMb', label: 'Max upload MB' },
  { key: 'retentionDays', label: 'File retention (days)' },
  { key: 'priority', label: 'Queue priority (1-100)' },
  { key: 'priceMonthlyUsd', label: 'List price USD / month' },
];
const FLAGS: { key: keyof Plan; label: string }[] = [
  { key: 'watermark', label: 'Watermark on exports' },
  { key: 'allCaptionStyles', label: 'All caption styles' },
  { key: 'customBackgrounds', label: 'Own photos / videos' },
  { key: 'allow60fps', label: '60 FPS export' },
  { key: 'projectHistory', label: 'Project history' },
  { key: 'extraExports', label: 'SRT / VTT export' },
];

export function PlansPage() {
  const isSuper = useIsSuper();
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api<Plan[]>('/admin/plans') });
  const providers = useQuery({ queryKey: ['providers'], queryFn: () => api<Provider[]>('/admin/providers') });
  if (plans.isLoading) return <Loading />;
  if (plans.error) return <ErrorBox error={plans.error} />;
  const maxCost = Math.max(
    0,
    ...(providers.data ?? []).filter((p) => p.enabled && p.configured).flatMap((p) => Object.values(p.pricing).map((x) => x.usdPerMillionChars / Math.max(0.1, x.creditMultiplier))),
  );
  return (
    <>
      <PageHead
        title="Plans & limits"
        sub="Limits are enforced by the API. Credits track real provider cost, so no plan promises unlimited generation."
      />
      {!isSuper && <div className="notice" style={{ marginBottom: 16 }}>Read-only: only a super admin can change prices and limits.</div>}
      <div className="grid grid-3">
        {plans.data!.map((p) => (
          <PlanCard key={p.code} plan={p} editable={isSuper} worstCostPerMillion={maxCost} />
        ))}
      </div>
    </>
  );
}

function PlanCard({ plan, editable, worstCostPerMillion }: { plan: Plan; editable: boolean; worstCostPerMillion: number }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Partial<Plan>>({});
  const save = useMutation({
    mutationFn: () => api(`/admin/plans/${plan.code}`, { method: 'PATCH', body: draft }),
    onSuccess: () => {
      setDraft({});
      void qc.invalidateQueries({ queryKey: ['plans'] });
    },
  });
  const v = { ...plan, ...draft };
  const worst = worstCaseMonthlyCostUsd(v, worstCostPerMillion);
  const net = v.priceMonthlyUsd * 0.7;
  const ok = v.priceMonthlyUsd === 0 || worst < net;
  return (
    <div className="card grid">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>{plan.name}</h2>
        <Badge tone="violet">{plan.code}</Badge>
      </div>
      <div className={ok ? 'notice' : 'error-box'}>
        Worst-case TTS cost {usd(worst)} / month vs {usd(net)} net revenue
        {worstCostPerMillion ? ` (at ${usd(worstCostPerMillion)} per 1M credits)` : ''}.
      </div>
      {NUMERIC.map((f) => (
        <label key={String(f.key)} className="field">
          {f.label}
          <input
            disabled={!editable}
            inputMode="decimal"
            value={v[f.key] === null ? '' : String(v[f.key])}
            placeholder={f.nullable ? 'unlimited' : ''}
            onChange={(e) => {
              const raw = e.target.value.trim();
              setDraft({ ...draft, [f.key]: raw === '' && f.nullable ? null : Number(raw) });
            }}
          />
        </label>
      ))}
      <label className="field">
        Voice tiers
        <div className="row">
          {['basic', 'standard', 'premium'].map((t) => (
            <label key={t} className="row" style={{ gap: 6 }}>
              <input
                type="checkbox"
                disabled={!editable}
                checked={v.voiceTiers.includes(t)}
                onChange={(e) => setDraft({ ...draft, voiceTiers: e.target.checked ? [...v.voiceTiers, t] : v.voiceTiers.filter((x) => x !== t) })}
              />
              {t}
            </label>
          ))}
        </div>
      </label>
      <label className="field">
        Max export resolution
        <select disabled={!editable} value={v.maxExportShortEdge} onChange={(e) => setDraft({ ...draft, maxExportShortEdge: Number(e.target.value) })}>
          <option value={720}>720p</option>
          <option value={1080}>1080p</option>
        </select>
      </label>
      {FLAGS.map((f) => (
        <div key={String(f.key)} className="row" style={{ justifyContent: 'space-between' }}>
          <span>{f.label}</span>
          <Toggle label={f.label} disabled={!editable} on={Boolean(v[f.key])} onChange={(x) => setDraft({ ...draft, [f.key]: x })} />
        </div>
      ))}
      <label className="field">
        RevenueCat entitlement
        <input disabled={!editable} value={v.revenueCatEntitlement ?? ''} onChange={(e) => setDraft({ ...draft, revenueCatEntitlement: e.target.value || null })} />
      </label>
      <ErrorBox error={save.error} />
      {editable && (
        <button className="btn btn-primary" disabled={!Object.keys(draft).length || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving…' : `Save ${plan.name} (${num(Object.keys(draft).length)} changes)`}
        </button>
      )}
    </div>
  );
}
