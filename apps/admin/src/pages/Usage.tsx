import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { num, usd } from '../lib/format';
import { BarChart, ErrorBox, Loading, PageHead, Stat } from '../components/ui';

interface Usage {
  tts: { day: string; provider: string; jobs: number; chars: number; costUsd: number; failed: number }[];
  renders: { day: string; renders: number; seconds: number }[];
  topUsers: { userId: string; email: string; planCode: string | null; chars: number; costUsd: number }[];
}

export function UsagePage() {
  const [days, setDays] = useState(30);
  const q = useQuery({ queryKey: ['usage', days], queryFn: () => api<Usage>(`/admin/usage?days=${days}`) });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const u = q.data!;
  const byDay = new Map<string, { cost: number; chars: number; jobs: number; failed: number }>();
  for (const r of u.tts) {
    const d = byDay.get(r.day) ?? { cost: 0, chars: 0, jobs: 0, failed: 0 };
    d.cost += r.costUsd;
    d.chars += r.chars;
    d.jobs += r.jobs;
    d.failed += r.failed;
    byDay.set(r.day, d);
  }
  const days_ = [...byDay.entries()];
  const total = days_.reduce((s, [, d]) => ({ cost: s.cost + d.cost, chars: s.chars + d.chars, jobs: s.jobs + d.jobs, failed: s.failed + d.failed }), { cost: 0, chars: 0, jobs: 0, failed: 0 });
  const providers = new Map<string, { cost: number; chars: number; jobs: number }>();
  for (const r of u.tts) {
    const p = providers.get(r.provider) ?? { cost: 0, chars: 0, jobs: 0 };
    p.cost += r.costUsd;
    p.chars += r.chars;
    p.jobs += r.jobs;
    providers.set(r.provider, p);
  }
  return (
    <>
      <PageHead
        title="Usage & costs"
        sub="Provider API spend is computed from the configured per-model prices."
        actions={
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        }
      />
      <div className="grid grid-4">
        <Stat label="API cost" value={usd(total.cost)} />
        <Stat label="Characters" value={num(total.chars)} />
        <Stat label="Generations" value={num(total.jobs)} hint={`${total.failed} failed (${total.jobs ? Math.round((total.failed / total.jobs) * 100) : 0}%)`} />
        <Stat label="Video exports" value={num(u.renders.reduce((s, r) => s + r.renders, 0))} hint={`${Math.round(u.renders.reduce((s, r) => s + r.seconds, 0) / 60)} min rendered`} />
      </div>
      <div className="spacer" />
      <div className="grid grid-2">
        <div className="card">
          <h2>Daily API cost</h2>
          <BarChart data={days_.map(([day, d]) => ({ label: day, value: d.cost, display: usd(d.cost) }))} />
        </div>
        <div className="card">
          <h2>Daily characters</h2>
          <BarChart data={days_.map(([day, d]) => ({ label: day, value: d.chars, display: num(d.chars) }))} />
        </div>
      </div>
      <div className="spacer" />
      <div className="grid grid-2">
        <div className="card">
          <h2>By provider</h2>
          <table>
            <thead><tr><th>Provider</th><th>Jobs</th><th>Characters</th><th>Cost</th></tr></thead>
            <tbody>
              {[...providers.entries()].map(([p, d]) => (
                <tr key={p}><td>{p}</td><td>{num(d.jobs)}</td><td>{num(d.chars)}</td><td>{usd(d.cost)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2>Top users by cost</h2>
          <table>
            <thead><tr><th>User</th><th>Plan</th><th>Characters</th><th>Cost</th></tr></thead>
            <tbody>
              {u.topUsers.map((t) => (
                <tr key={t.userId}><td>{t.email}</td><td>{t.planCode}</td><td>{num(t.chars)}</td><td>{usd(t.costUsd)}</td></tr>
              ))}
            </tbody>
          </table>
          {!u.topUsers.length && <div className="empty">No usage yet</div>}
        </div>
      </div>
    </>
  );
}
