import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { num, usd } from '../lib/format';
import { ErrorBox, Loading, PageHead, Stat } from '../components/ui';

interface Stats {
  users: { total: number; new7d: number; new30d: number; blocked: number; active30d: number; byPlan: Record<string, number> };
  today: { generations: number; failedGenerations: number; renders: number };
  month: { billableChars: number; providerCostUsd: number; byProvider: { provider: string; jobs: number; chars: number; costUsd: number }[]; estimatedMrrUsd: number; estimatedNetMrrUsd: number };
  subscriptions: Record<string, number>;
  queues: { tts: Record<string, number>; render: Record<string, number> };
  budgets: { provider: string; name: string; budgetUsd: number | null; spentUsd: number; pct: number | null; exceeded: boolean }[];
}

export function DashboardPage() {
  const q = useQuery({ queryKey: ['stats'], queryFn: () => api<Stats>('/admin/stats'), refetchInterval: 15_000 });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const s = q.data!;
  const margin = s.month.estimatedNetMrrUsd - s.month.providerCostUsd;
  const queue = (c: Record<string, number>) => (c.waiting ?? 0) + (c.prioritized ?? 0) + (c.delayed ?? 0);
  return (
    <>
      <PageHead title="Dashboard" sub="Live overview of accounts, generation and costs (refreshes every 15 s)." />
      {s.budgets
        .filter((b) => (b.pct ?? 0) >= 80)
        .map((b) => (
          <div key={b.provider} className={b.exceeded ? 'error-box' : 'notice'} style={{ marginBottom: 12 }}>
            {b.name}: {usd(b.spentUsd)} of {usd(b.budgetUsd ?? 0)} monthly budget ({b.pct}%)
            {b.exceeded ? ' – new generations are rerouted to other providers or rejected.' : '.'}
          </div>
        ))}
      <div className="grid grid-4">
        <Stat label="Users" value={num(s.users.total)} hint={`+${s.users.new7d} in 7 days · ${s.users.blocked} blocked`} />
        <Stat label="Active (30 d)" value={num(s.users.active30d)} hint="generated at least once" />
        <Stat label="Generations today" value={num(s.today.generations)} hint={`${s.today.failedGenerations} failed · ${s.today.renders} video exports`} />
        <Stat label="Provider cost (month)" value={usd(s.month.providerCostUsd)} hint={`${num(s.month.billableChars)} characters`} />
      </div>
      <div className="spacer" />
      <div className="grid grid-4">
        <Stat label="Est. MRR (gross)" value={usd(s.month.estimatedMrrUsd)} hint="active store subscriptions × list price" />
        <Stat label="Est. MRR (net)" value={usd(s.month.estimatedNetMrrUsd)} hint="after 30% store fee" />
        <Stat label="Margin after TTS" value={<span style={{ color: margin >= 0 ? '#86efac' : '#fca5a5' }}>{usd(margin)}</span>} hint="net MRR − provider cost" />
        <Stat label="Queues" value={`${queue(s.queues.tts)} / ${queue(s.queues.render)}`} hint={`TTS / video waiting · ${s.queues.tts.active ?? 0} + ${s.queues.render.active ?? 0} active`} />
      </div>
      <div className="spacer" />
      <div className="grid grid-2">
        <div className="card">
          <h2>Users by plan</h2>
          <table>
            <thead>
              <tr><th>Plan</th><th>Users</th><th>Paying (store)</th></tr>
            </thead>
            <tbody>
              {['FREE', 'PRO', 'BUSINESS'].map((p) => (
                <tr key={p}><td>{p}</td><td>{num(s.users.byPlan[p] ?? 0)}</td><td>{num(s.subscriptions[p] ?? 0)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2>Cost by provider (this month)</h2>
          {s.month.byProvider.length ? (
            <table>
              <thead>
                <tr><th>Provider</th><th>Jobs</th><th>Characters</th><th>Cost</th></tr>
              </thead>
              <tbody>
                {s.month.byProvider.map((p) => (
                  <tr key={p.provider}><td>{p.provider}</td><td>{num(p.jobs)}</td><td>{num(p.chars)}</td><td>{usd(p.costUsd)}</td></tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="empty">No generations this month</div>
          )}
        </div>
      </div>
    </>
  );
}
