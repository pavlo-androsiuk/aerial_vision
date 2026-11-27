import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { date, num, usd } from '../lib/format';
import type { AdminUserRow } from '../lib/types';
import { Badge, Drawer, ErrorBox, Loading, PageHead } from '../components/ui';
import { useIsSuper, useMe } from '../main';

interface UserDetail extends AdminUserRow {
  blockReason: string | null;
  creditLimitOverride: number | null;
  bonusCredits: number;
  appLanguage: string;
  subscription: { planCode: string; status: string; store: string; currentPeriodEnd: string | null } | null;
  identities: { provider: string }[];
  projects: number;
  jobs: { id: string; status: string; language: string; provider: string; billableChars: number; costUsd: number; createdAt: string; errorCode: string | null; isPreview: boolean }[];
  renders: { id: string; status: string; quality: string; aspectRatio: string; durationSec: number | null; createdAt: string }[];
  entitlements: { creditLimit: number; creditsUsed: number; creditsRemaining: number; renderSecondsUsed: number; renderSecondsLimit: number };
}

export function UsersPage() {
  const [q, setQ] = useState('');
  const [plan, setPlan] = useState('');
  const [blocked, setBlocked] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const params = new URLSearchParams({ ...(q ? { q } : {}), ...(plan ? { plan } : {}), ...(blocked ? { blocked } : {}), limit: '50' });
  const list = useQuery({ queryKey: ['users', q, plan, blocked], queryFn: () => api<{ items: AdminUserRow[]; total: number }>(`/admin/users?${params}`) });

  return (
    <>
      <PageHead title="Users" sub={list.data ? `${num(list.data.total)} matching accounts` : undefined} />
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <input placeholder="Search e-mail, name, username or ID…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 220 }} aria-label="Search users" />
          <select value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="Plan filter">
            <option value="">All plans</option>
            <option>FREE</option>
            <option>PRO</option>
            <option>BUSINESS</option>
          </select>
          <select value={blocked} onChange={(e) => setBlocked(e.target.value)} aria-label="Status filter">
            <option value="">Any status</option>
            <option value="false">Active</option>
            <option value="true">Blocked</option>
          </select>
        </div>
        {list.isLoading ? <Loading /> : <ErrorBox error={list.error} />}
        {list.data && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>User</th><th>Plan</th><th>Role</th><th>Status</th><th>Joined</th><th>Last login</th></tr>
              </thead>
              <tbody>
                {list.data.items.map((u) => (
                  <tr key={u.id} className="clickable" onClick={() => setSelected(u.id)}>
                    <td>
                      <div>{u.email}</div>
                      <div className="faint">{u.displayName}{u.username ? ` · @${u.username}` : ''}</div>
                    </td>
                    <td><Badge tone={u.planCode === 'FREE' ? undefined : 'violet'}>{u.planCode}</Badge></td>
                    <td>{u.role === 'USER' ? <span className="muted">User</span> : <Badge tone="amber">{u.role}</Badge>}</td>
                    <td>{u.blockedAt ? <Badge tone="red">Blocked</Badge> : u.emailVerifiedAt ? <Badge tone="green">Active</Badge> : <Badge>Unverified</Badge>}</td>
                    <td>{date(u.createdAt)}</td>
                    <td>{date(u.lastLoginAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!list.data.items.length && <div className="empty">No users found</div>}
          </div>
        )}
      </div>
      <Drawer open={!!selected} onClose={() => setSelected(null)}>
        {selected && <UserDetailPanel id={selected} onClose={() => setSelected(null)} />}
      </Drawer>
    </>
  );
}

function UserDetailPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const me = useMe();
  const isSuper = useIsSuper();
  const q = useQuery({ queryKey: ['user', id], queryFn: () => api<UserDetail>(`/admin/users/${id}`) });
  const [reason, setReason] = useState('');
  const update = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<UserDetail>(`/admin/users/${id}`, { method: 'PATCH', body }),
    onSuccess: (data) => {
      qc.setQueryData(['user', id], data);
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const u = q.data!;
  const self = u.id === me.id;
  const canManage = isSuper || u.role === 'USER';

  return (
    <div className="grid">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 style={{ fontSize: 18 }}>{u.email}</h1>
          <div className="faint mono">{u.id}</div>
        </div>
        <button className="btn btn-sm" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <ErrorBox error={update.error} />
      <div className="grid grid-2">
        <div className="card">
          <div className="stat-label">Credits</div>
          <div className="stat-value" style={{ fontSize: 20 }}>{num(u.entitlements.creditsUsed)} / {num(u.entitlements.creditLimit)}</div>
        </div>
        <div className="card">
          <div className="stat-label">Video export</div>
          <div className="stat-value" style={{ fontSize: 20 }}>{Math.round(u.entitlements.renderSecondsUsed / 60)} / {Math.round(u.entitlements.renderSecondsLimit / 60)} min</div>
        </div>
      </div>
      <div className="card grid">
        <h2>Account</h2>
        <div className="muted">
          Sign-in: {u.identities.map((i) => i.provider).join(', ')} · Language: {u.appLanguage} · Projects: {u.projects}
          {u.subscription ? ` · Subscription: ${u.subscription.planCode} (${u.subscription.store}, ${u.subscription.status})` : ''}
        </div>
        <div className="row">
          <label className="field">
            Plan
            <select value={u.planCode} disabled={!canManage || update.isPending} onChange={(e) => update.mutate({ planCode: e.target.value })}>
              <option>FREE</option>
              <option>PRO</option>
              <option>BUSINESS</option>
            </select>
          </label>
          <label className="field">
            Role {isSuper ? '' : '(super admin only)'}
            <select value={u.role} disabled={!isSuper || self || update.isPending} onChange={(e) => update.mutate({ role: e.target.value })}>
              <option>USER</option>
              <option>ADMIN</option>
              <option>SUPER_ADMIN</option>
            </select>
          </label>
        </div>
        <LimitsEditor u={u} disabled={!canManage || update.isPending} onSave={(body) => update.mutate(body)} />
        {u.blockedAt ? (
          <div className="row">
            <Badge tone="red">Blocked {date(u.blockedAt)}{u.blockReason ? ` – ${u.blockReason}` : ''}</Badge>
            <button className="btn btn-sm" disabled={!canManage || self} onClick={() => update.mutate({ blocked: false })}>Unblock</button>
          </div>
        ) : (
          <div className="row">
            <input placeholder="Reason (visible in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} style={{ flex: 1 }} />
            <button className="btn btn-sm btn-danger" disabled={!canManage || self} onClick={() => update.mutate({ blocked: true, blockReason: reason || undefined })}>Block account</button>
          </div>
        )}
      </div>
      <div className="card">
        <h2>Recent generations</h2>
        <table>
          <tbody>
            {u.jobs.map((j) => (
              <tr key={j.id}>
                <td>{date(j.createdAt)}</td>
                <td>{j.language.toUpperCase()} · {j.provider}{j.isPreview ? ' · preview' : ''}</td>
                <td>{num(j.billableChars)} ch · {usd(j.costUsd)}</td>
                <td><Badge tone={j.status === 'COMPLETED' ? 'green' : j.status === 'FAILED' ? 'red' : undefined}>{j.status}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!u.jobs.length && <div className="empty">No generations</div>}
      </div>
    </div>
  );
}

function LimitsEditor({ u, disabled, onSave }: { u: UserDetail; disabled: boolean; onSave: (b: Record<string, unknown>) => void }) {
  const [override, setOverride] = useState(u.creditLimitOverride?.toString() ?? '');
  const [bonus, setBonus] = useState(String(u.bonusCredits));
  return (
    <div className="row" style={{ alignItems: 'flex-end' }}>
      <label className="field">
        Monthly credit override
        <input inputMode="numeric" placeholder="plan default" value={override} onChange={(e) => setOverride(e.target.value.replace(/\D/g, ''))} />
      </label>
      <label className="field">
        Bonus credits
        <input inputMode="numeric" value={bonus} onChange={(e) => setBonus(e.target.value.replace(/[^\d-]/g, ''))} />
      </label>
      <button
        className="btn btn-sm"
        disabled={disabled}
        onClick={() => onSave({ creditLimitOverride: override === '' ? null : Number(override), bonusCredits: Number(bonus || 0) })}
      >
        Save limits
      </button>
    </div>
  );
}
