import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { date } from '../lib/format';
import { ErrorBox, Loading, PageHead } from '../components/ui';

interface AuditEntry {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
  ip: string | null;
  createdAt: string;
}

export function AuditPage() {
  const [action, setAction] = useState('');
  const q = useInfiniteQuery({
    queryKey: ['audit', action],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      api<{ items: AuditEntry[]; nextCursor: string | null }>(`/admin/audit-logs?${new URLSearchParams({ ...(action ? { action } : {}), ...(pageParam ? { cursor: pageParam } : {}) })}`),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      <PageHead
        title="Audit log"
        sub="Append-only record of administrative and security-relevant operations."
        actions={
          <select value={action} onChange={(e) => setAction(e.target.value)} aria-label="Action filter">
            <option value="">All actions</option>
            <option value="admin.user">User management</option>
            <option value="admin.plan">Plans</option>
            <option value="admin.provider">Providers</option>
            <option value="admin.voice">Voices</option>
            <option value="admin.caption_style">Caption styles</option>
            <option value="admin.background">Backgrounds</option>
            <option value="auth">Authentication</option>
            <option value="billing">Billing</option>
            <option value="user">Account deletion</option>
          </select>
        }
      />
      {q.isLoading ? <Loading /> : <ErrorBox error={q.error} />}
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th><th>IP</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{date(r.createdAt)}</td>
                <td>{r.actorEmail ?? (r.actorId ? <span className="mono">{r.actorId.slice(0, 10)}</span> : <span className="faint">system</span>)}</td>
                <td className="mono">{r.action}</td>
                <td>{r.targetType} <span className="mono faint">{r.targetId?.slice(0, 12)}</span></td>
                <td className="mono faint" style={{ maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={JSON.stringify(r.metadata)}>
                  {JSON.stringify(r.metadata)}
                </td>
                <td className="mono faint">{r.ip ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && !q.isLoading && <div className="empty">No entries</div>}
        {q.hasNextPage && (
          <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
            <button className="btn" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>Load more</button>
          </div>
        )}
      </div>
    </>
  );
}
