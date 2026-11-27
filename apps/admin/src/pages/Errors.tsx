import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { date } from '../lib/format';
import { Badge, ErrorBox, Loading, PageHead } from '../components/ui';

interface ErrorEvent {
  id: string;
  source: string;
  code: string;
  message: string;
  stack: string | null;
  context: Record<string, unknown> | null;
  userId: string | null;
  createdAt: string;
}

export function ErrorsPage() {
  const [source, setSource] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['errors', source],
    queryFn: () => api<{ items: ErrorEvent[]; summary7d: { source: string; code: string; count: number }[] }>(`/admin/errors${source ? `?source=${source}` : ''}`),
    refetchInterval: 30_000,
  });
  return (
    <>
      <PageHead
        title="Errors"
        sub="Server errors, failed generations and failed exports (kept 90 days)."
        actions={
          <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source">
            <option value="">All sources</option>
            <option value="api">API</option>
            <option value="tts">TTS</option>
            <option value="render">Render</option>
          </select>
        }
      />
      {q.isLoading ? <Loading /> : <ErrorBox error={q.error} />}
      {q.data && (
        <>
          <div className="card">
            <h2>Last 7 days</h2>
            <div className="row">
              {q.data.summary7d.map((s) => (
                <Badge key={`${s.source}-${s.code}`} tone="red">{s.source} · {s.code} × {s.count}</Badge>
              ))}
              {!q.data.summary7d.length && <span className="muted">No errors 🎉</span>}
            </div>
          </div>
          <div className="spacer" />
          <div className="card table-wrap">
            <table>
              <thead><tr><th>Time</th><th>Source</th><th>Code</th><th>Message</th><th>User</th></tr></thead>
              <tbody>
                {q.data.items.map((e) => (
                  <Fragment key={e.id}>
                    <tr className="clickable" onClick={() => setOpen(open === e.id ? null : e.id)}>
                      <td>{date(e.createdAt)}</td>
                      <td><Badge>{e.source}</Badge></td>
                      <td className="mono">{e.code}</td>
                      <td>{e.message.slice(0, 140)}</td>
                      <td className="mono faint">{e.userId?.slice(0, 10) ?? '—'}</td>
                    </tr>
                    {open === e.id && (
                      <tr>
                        <td colSpan={5}>
                          <pre className="mono" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{JSON.stringify(e.context, null, 2)}{'\n'}{e.stack}</pre>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
            {!q.data.items.length && <div className="empty">No errors recorded</div>}
          </div>
        </>
      )}
    </>
  );
}
